// A read's own life: draft, published, finished or canceled, with its schedule and its leader. A read is a row of `clubs`. Its
// state is worked out from its dates and never stored. Seats are in seats.ts; who may see what is read-gate.ts.
import type { ReadState, UpdateBookClubInput, UpdateReadInput } from "@foxing/types";
import { and, eq, isNull, sql } from "drizzle-orm";
import { recurs } from "../billing";
import type { Db } from "../db";
import { emit, type EventActor } from "../events";
import * as clubsRepo from "../repositories/clubs";
import { getProfileById } from "../repositories/profiles";
import * as readsRepo from "../repositories/reads";
import type { ReadSpan } from "../repositories/reads";
import { bookRights, books, clubs } from "../schema";
import { DAY_MS } from "../time";
import type { z } from "zod";
import type { createReadInput } from "../validators/reads";
import { requireLeader, requireModerator, requireRead, type SeatBilling } from "./club-guards";
import { domainErrors } from "./errors";
import { assertAllowed } from "./word-filter";
import { SEATED } from "./membership";
import { bookKind } from "./chapters";
import { respace } from "./read-schedule";

type Read = clubsRepo.Club;
type Dates = Pick<Read, "publishedAt" | "finishedAt" | "cancelledAt" | "selfPaced" | "isWriter">;

/** A person leads at most this many unfinished reads. */
const LEADING_LIMIT = 20;
/** A scheduled read finishes by itself this long after its last chapter opens, once every chapter has a date. */
export const FINISHES_AFTER_MS = 14 * DAY_MS;

export function readState(read: Dates, span: ReadSpan | undefined, nowMs: number): ReadState {
  if (read.cancelledAt) return "cancelled"; // codespell:ignore
  if (!read.publishedAt) return "draft";
  if (read.finishedAt) return "finished";
  // A writer's page never ends by its dates, however long its last chapter has been open.
  if (read.selfPaced || read.isWriter) return "running";
  // A chapter with no date has yet to open, so the read is not over however old its dated ones are.
  const allDated = !!span && span.dated === span.count;
  if (allDated && span.last && span.last.getTime() + FINISHES_AFTER_MS <= nowMs) return "finished";
  return span?.first && span.first.getTime() <= nowMs ? "running" : "open";
}

/** When a finished read ended: the day its leader closed it, or two weeks after its last chapter opened. */
export function finishedAtMs(read: Dates, span: ReadSpan | undefined): number | null {
  if (read.finishedAt) return read.finishedAt.getTime();
  return span?.last ? span.last.getTime() + FINISHES_AFTER_MS : null;
}

/** People may join while a read is open or running, and a finished one only when it is self-paced. */
export function isJoinable(read: Dates, state: ReadState): boolean {
  return state === "open" || state === "running" || (state === "finished" && read.selfPaced);
}

/** A read's book is a classic, a listing, the leader's own release, or one on its writer's page that they let clubs pick. Never an upload. */
export async function usableBook(
  db: Db,
  userId: string,
  bookId: string,
): Promise<{ title: string }> {
  const [book] = await db
    .select({
      title: books.title,
      sourceType: books.sourceType,
      addedBy: books.addedBy,
      withdrawnAt: books.withdrawnAt,
      offered: sql<number>`${books.openToClubs} AND ${books.freeChapters} IS NOT NULL`,
    })
    .from(books)
    .where(eq(books.id, bookId));
  const release = !!book && bookKind(book) === "release";
  const closed = release && book.addedBy !== userId && !book.offered;
  if (!book || book.sourceType === "upload" || closed) {
    throw domainErrors.notFound("Book not found.");
  }
  if (book.withdrawnAt) throw domainErrors.conflict("That book has been withdrawn.");
  return book;
}

/** A read's changes; a book club's own row may also take yearly dues and its own links (validators: updateBookClubInput). */
type ReadPatch = Omit<UpdateReadInput, "price"> &
  Pick<UpdateBookClubInput, "price" | "shopUrl" | "websiteUrl">;

function columns(input: ReadPatch): Partial<typeof clubs.$inferInsert> {
  const { price } = input;
  const set: Partial<typeof clubs.$inferInsert> = {
    name: input.title,
    description: input.about,
    currentBookId: input.bookId,
    visibility: input.visibility,
    memberApproval: input.memberApproval,
    maxMembers: input.seatLimit,
    timezone: input.timezone,
    startsOn: input.startsOn,
    openTime: input.openTime,
    pace: input.pace,
    selfPaced: input.selfPaced,
    adultsOnly: input.adultsOnly,
    joinQuestions: input.joinQuestions,
    rules: input.rules,
    welcome: input.welcome,
    shopUrl: input.shopUrl,
    websiteUrl: input.websiteUrl,
    ...(price !== undefined && {
      priceCents: price?.cents ?? null,
      currency: price?.currency ?? null,
      priceKind: price?.kind ?? null,
    }),
  };
  return Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined));
}

/** A draft, led by its maker. Nobody else sees it until it is published. */
export async function createRead(
  db: Db,
  actor: EventActor,
  input: z.infer<typeof createReadInput>,
  invite: string[] = [],
): Promise<Read> {
  const book = input.bookId ? await usableBook(db, actor.userId, input.bookId) : null;
  assertAllowed(
    // A book's own title is not the leader's words.
    book ? input.title.replace(book.title, "") : input.title,
    input.about,
    input.rules,
    input.welcome,
    ...(input.joinQuestions ?? []),
  );
  if ((await readsRepo.countOpenReads(db, actor.userId)).leading >= LEADING_LIMIT) {
    throw domainErrors.quota(`You can lead ${LEADING_LIMIT} unfinished reads at a time.`);
  }
  return clubsRepo.createClub(db, actor.userId, { ...columns(input), name: input.title }, invite);
}

/** The settings a read's dates are worked out from: a change to one moves the unopened chapters. */
const SCHEDULE_FIELDS = ["startsOn", "openTime", "pace", "timezone"] as const;

/** The leader changes anything; a co-leader the about text only. The book, and whether it has dates, are fixed once it is published. */
export async function updateRead(
  db: Db,
  actor: EventActor,
  readId: string,
  patch: ReadPatch,
  billing: SeatBilling,
  now = new Date(),
): Promise<Read> {
  const read = await requireRead(db, readId);
  assertAllowed(
    patch.title,
    patch.about,
    patch.rules,
    patch.welcome,
    ...(patch.joinQuestions ?? []),
  );
  if (read.creatorId !== actor.userId) {
    await requireModerator(db, readId, actor.userId);
    if (Object.keys(patch).some((key) => key !== "about")) {
      throw domainErrors.forbidden("Only the read's leader can change that.");
    }
  }
  if (patch.bookId && patch.bookId !== read.currentBookId) {
    if (read.publishedAt) throw domainErrors.conflict("A published read keeps its book.");
    await usableBook(db, actor.userId, patch.bookId);
    await readsRepo.writeSchedule(db, readId, []); // the old book's chapters are not this book's
  }
  // Dated chapters would close to the people already in them, and undated ones all open at once.
  if (read.publishedAt && (patch.selfPaced ?? read.selfPaced) !== read.selfPaced)
    throw domainErrors.conflict("A published read stays at its own pace, or on its dates.");
  const set = columns(patch);
  // A published read takes a price, or the mark for adults, only from a leader who could have published it with one.
  if (read.publishedAt && (set.priceCents || set.adultsOnly)) {
    requirePublishable(await publishNeeds(db, { ...read, ...set }, billing));
  }
  // The price is taken away, or a monthly or yearly one is asked another way: what was sold under it ends with the time paid for.
  // Stripe first, as on a writer's page: a seat it could not stop charging for has not ended, and is asked again.
  const ends =
    set.priceCents === null ||
    (!!set.priceKind && set.priceKind !== read.priceKind && recurs(read.priceKind));
  if (read.publishedAt && read.priceCents && ends) await billing.closeReadBilling(readId, "ending");
  const updated = (await clubsRepo.updateClub(db, readId, set)) ?? read;
  const moved = SCHEDULE_FIELDS.some(
    (key) => key in set && JSON.stringify(set[key]) !== JSON.stringify(read[key]),
  );
  if (moved) await respace(db, actor, updated, now);
  return updated;
}

/** A draft can be deleted; a published read can only be finished or canceled. */
export async function deleteRead(db: Db, actor: EventActor, readId: string): Promise<void> {
  const read = await requireLeader(db, readId, actor.userId);
  if (read.publishedAt) {
    throw domainErrors.conflict("A published read can only be finished or canceled.");
  }
  await clubsRepo.deleteClub(db, readId);
}

type PublishNeed = "book" | "chapters" | "payouts" | "adult" | "not_in_select";

/**
 * What publishing still needs: a book, one chapter or more and, for a price, a leader of 18 or over who can be paid. A read for
 * adults is led by one too. A writer's own release also needs their word that it is not in Amazon's KDP Select, which allows the book
 * nowhere else.
 */
export async function publishNeeds(
  db: Db,
  read: Read,
  billing: Pick<SeatBilling, "payoutsEnabled">,
) {
  const needs: PublishNeed[] = [];
  // A book club (book-clubs.ts) is published as it is made and has no book of its own.
  if (!read.publishedAt || read.currentBookId || read.clubId) {
    if (!read.currentBookId) needs.push("book");
    else {
      const [rights] = await db
        .select({ notInSelectAt: bookRights.notInSelectAt })
        .from(bookRights)
        .where(eq(bookRights.bookId, read.currentBookId));
      if (rights && !rights.notInSelectAt) needs.push("not_in_select");
    }
    const chapters = (await readsRepo.chapterSpans(db, [read.id])).get(read.id)?.count ?? 0;
    if (chapters === 0) needs.push("chapters");
  }
  if (read.priceCents && !(await billing.payoutsEnabled(read.creatorId))) needs.push("payouts");
  if (read.priceCents || read.adultsOnly) {
    if (!(await getProfileById(db, read.creatorId))?.adultConfirmedAt) needs.push("adult");
  }
  return needs;
}

export const SELECT_FIRST =
  "Say on the book's own page that it is not in KDP Select. Amazon does not allow a book in Select to be anywhere else, Foxing included.";

export function requirePublishable(needs: PublishNeed[]): void {
  if (needs.includes("book")) throw domainErrors.validation("Choose the read's book first.");
  if (needs.includes("chapters")) throw domainErrors.validation("Add a chapter to the read first.");
  if (needs.includes("not_in_select")) throw domainErrors.validation(SELECT_FIRST);
  if (needs.includes("adult")) throw domainErrors.adultRequired();
  if (needs.includes("payouts")) {
    throw domainErrors.payoutsRequired("Set up payouts before you publish a read with a price.");
  }
}

export async function publishRead(
  db: Db,
  actor: EventActor,
  readId: string,
  billing: Pick<SeatBilling, "payoutsEnabled">,
  now = new Date(),
): Promise<Read> {
  const read = await requireLeader(db, readId, actor.userId);
  if (read.publishedAt) return read;
  requirePublishable(await publishNeeds(db, read, billing));
  // Two presses at once: the second finds it published, and tells nobody again.
  const [published] = await db
    .update(clubs)
    .set({ publishedAt: now, updatedAt: now })
    .where(and(eq(clubs.id, readId), isNull(clubs.publishedAt)))
    .returning();
  if (!published) return requireRead(db, readId);
  // A book club's read seats its members as it is made, and the next read invites the last one's: publishing is when they hear of it.
  const about = { readId, readTitle: read.name };
  const seated = await clubsRepo.listActiveMemberIds(db, readId, actor.userId);
  if (seated.length > 0)
    await emit(db, "read.seat.confirmed", actor, { ...about, recipientIds: seated });
  const invited = await clubsRepo.listInvitedIds(db, readId);
  if (invited.length > 0)
    await emit(db, "read.seat.invited", actor, { ...about, recipientIds: invited });
  return published;
}

async function running(db: Db, actor: EventActor, readId: string): Promise<Read> {
  const read = await requireLeader(db, readId, actor.userId);
  if (read.isWriter) throw domainErrors.notFound("Read not found.");
  if (!read.publishedAt) throw domainErrors.conflict("This read is still a draft.");
  if (read.cancelledAt) throw domainErrors.conflict("This read was canceled.");
  return read;
}

/**
 * The leader ends the read. Its seats keep the text that had opened, notes and talk; monthly seats stop charging, and who paid
 * shortly before for a read at their own pace, or for chapters that had not opened, is refunded by the rule, which ends a seat
 * refunded in full.
 */
export async function finishRead(
  db: Db,
  actor: EventActor,
  readId: string,
  billing: SeatBilling,
  now = new Date(),
): Promise<Read> {
  const read = await running(db, actor, readId);
  if (read.finishedAt) {
    // Asked again: a subscription Stripe could not stop the first time is stopped now.
    await billing.closeReadBilling(readId, "finished");
    return read;
  }
  const finished = await clubsRepo.updateClub(db, readId, { finishedAt: now });
  await billing.closeReadBilling(readId, "finished");
  return finished ?? read;
}

/**
 * The leader reopens a read they finished: its seats are as they were and people can join again. Not a read with monthly seats,
 * whose charging stopped when it was finished and is not started again from here.
 */
export async function reopenRead(db: Db, actor: EventActor, readId: string): Promise<Read> {
  const read = await running(db, actor, readId);
  const span = (await readsRepo.chapterSpans(db, [readId])).get(readId);
  if (readState({ ...read, finishedAt: null }, span, Date.now()) === "finished")
    throw domainErrors.conflict(
      "Its last chapter opened more than two weeks ago, so this read is over. Start the next read with the same people.",
    );
  if (!read.finishedAt) return read;
  if (read.priceCents && read.priceKind === "monthly")
    throw domainErrors.conflict(
      "A read with monthly seats cannot be reopened. Start the next read with the same people.",
    );
  return (await clubsRepo.updateClub(db, readId, { finishedAt: null })) ?? read;
}

/** The seats still waiting for one: these end with the read whatever it costs. */
const WAITING = ["invited", "requested", "waitlisted", "pending_payment"] as const;

/**
 * Canceled: nothing more opens. Every seat that ends, ends here and at once: each paid seat (what the refund rule owes it goes back) and
 * everyone still waiting for one. A free seat keeps what had opened, read only. The leader's own seat stays.
 */
export async function cancelRead(
  db: Db,
  actor: EventActor,
  readId: string,
  billing: SeatBilling,
  now = new Date(),
): Promise<{ read: Read; refunds: number }> {
  const read = await requireLeader(db, readId, actor.userId);
  if (!read.publishedAt) throw domainErrors.conflict("This read is still a draft.");
  const paid = !!read.priceCents;
  // Asked again, every step runs again and changes only what the first time did not finish: nobody is told twice, a seat ends once.
  const at = read.cancelledAt ?? now;
  const canceled = await clubsRepo.updateClub(db, readId, { cancelledAt: at });
  await readsRepo.dropUnopenedDates(db, readId, at);
  // Readers are told before their seats end and Stripe is asked, so a fault at either never leaves them untold.
  const recipientIds = await clubsRepo.listActiveMemberIds(db, readId, read.creatorId);
  if (recipientIds.length > 0) {
    const payload = { recipientIds, readId, readTitle: read.name, refunded: paid };
    await emit(db, "read.canceled", actor, payload);
  }
  await readsRepo.endSeats(db, readId, paid ? [...SEATED, ...WAITING] : WAITING, read.creatorId);
  const refunds = await billing.closeReadBilling(readId, "canceled");
  return { read: canceled ?? read, refunds };
}

export async function rotateInviteCode(db: Db, actor: EventActor, readId: string): Promise<string> {
  await requireLeader(db, readId, actor.userId);
  return clubsRepo.rotateJoinCode(db, readId);
}

/** "Start the next read with these people": a draft with this read's settings but its price, and an invitation for every seat. */
export async function startNextRead(
  db: Db,
  actor: EventActor,
  readId: string,
  input: { title: string; bookId?: string },
): Promise<Read> {
  const from = await requireLeader(db, readId, actor.userId);
  const people = await clubsRepo.listActiveMemberIds(db, readId, actor.userId);
  return createRead(
    db,
    actor,
    {
      ...input,
      timezone: from.timezone,
      openTime: from.openTime,
      visibility: from.visibility as "public" | "private",
      memberApproval: from.memberApproval,
      selfPaced: from.selfPaced,
      adultsOnly: from.adultsOnly,
      ...(from.rules && { rules: from.rules }),
      ...(from.welcome && { welcome: from.welcome }),
      ...(from.joinQuestions && { joinQuestions: from.joinQuestions }),
      ...(from.pace && { pace: from.pace }),
      ...(from.maxMembers && { seatLimit: from.maxMembers }),
    },
    people,
  );
}

export { handOverRead } from "./read-handover";
export * from "./read-schedule";
