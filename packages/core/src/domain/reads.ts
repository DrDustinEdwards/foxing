// A read's own life: draft, published, finished or canceled, with its schedule and its leader. A read is a row of `clubs`. Its
// state is worked out from its dates and never stored. Seats are in seats.ts; who may see what is read-gate.ts.
import type { ReadState } from "@foxing/types";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { chunked, rowsPerInsert, type Db } from "../db";
import { emit, type EventActor } from "../events";
import * as clubsRepo from "../repositories/clubs";
import { getProfileById } from "../repositories/profiles";
import * as readsRepo from "../repositories/reads";
import type { ChapterSpan } from "../repositories/reads";
import {
  bookRights,
  books,
  clubMeetings,
  clubMembers,
  clubPolls,
  clubThreads,
  clubs,
  notifications,
} from "../schema";
import type { UpdateBookClubInput, UpdateReadInput } from "../validators/reads";
import type { z } from "zod";
import type { createReadInput } from "../validators/reads";
import {
  requireClub,
  requireLeader,
  requireModerator,
  requireRead,
  type SeatBilling,
} from "./club-guards";
import { domainErrors } from "./errors";
import { assertAllowed } from "./word-filter";
import { canModerate, isActiveMember, SEATED } from "./membership";
import { bookKind } from "./chapters";
import { respace } from "./read-schedule";

type Read = clubsRepo.Club;
type Dates = Pick<Read, "publishedAt" | "finishedAt" | "cancelledAt" | "selfPaced" | "isWriter">;

/** A person leads at most this many unfinished reads. */
export const LEADING_LIMIT = 20;
/** A scheduled read finishes by itself this long after its last chapter opens, once every chapter has a date. */
const FINISHES_AFTER_MS = 14 * 86_400_000;

export function readState(read: Dates, span: ChapterSpan | undefined, nowMs: number): ReadState {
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
export function finishedAtMs(read: Dates, span: ChapterSpan | undefined): number | null {
  if (read.finishedAt) return read.finishedAt.getTime();
  return span?.last ? span.last.getTime() + FINISHES_AFTER_MS : null;
}

/** People may join while a read is open or running, and a finished one only when it is self-paced. */
export function isJoinable(read: Dates, state: ReadState): boolean {
  return state === "open" || state === "running" || (state === "finished" && read.selfPaced);
}

/** A read's book is a classic, a listing, the leader's own release, or one on its writer's page that they let clubs pick. Never an upload. */
export async function usableBook(db: Db, userId: string, bookId: string): Promise<void> {
  const [book] = await db
    .select({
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
}

/** A read's changes; a book club's own row may also take yearly dues and its own links (validators: updateBookClubInput). */
type ReadPatch = Omit<UpdateReadInput, "price"> &
  Pick<UpdateBookClubInput, "price" | "shopUrl" | "websiteUrl">;

function columns(input: ReadPatch): Partial<typeof clubs.$inferInsert> {
  const { price } = input;
  const set: Partial<typeof clubs.$inferInsert> = {
    name: input.title,
    description: input.about,
    coverUrl: input.coverUrl,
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
  assertAllowed(
    input.title,
    input.about,
    input.rules,
    input.welcome,
    ...(input.joinQuestions ?? []),
  );
  if ((await readsRepo.countOpenReads(db, actor.userId)).leading >= LEADING_LIMIT) {
    throw domainErrors.quota(`You can lead ${LEADING_LIMIT} unfinished reads at a time.`);
  }
  if (input.bookId) await usableBook(db, actor.userId, input.bookId);
  const read = await clubsRepo.createClub(db, actor.userId, { name: input.title });
  const seats = invite.map((userId) => ({
    clubId: read.id,
    userId,
    status: "invited",
    invitedBy: actor.userId,
  }));
  for (const rows of chunked(seats, rowsPerInsert(8))) await db.insert(clubMembers).values(rows);
  return (await clubsRepo.updateClub(db, read.id, columns(input))) ?? read;
}

/** The settings a read's dates are worked out from: a change to one moves the unopened chapters. */
const SCHEDULE_FIELDS = ["startsOn", "openTime", "pace", "timezone"] as const;

/** The leader changes anything; a co-leader the about text only. The book is fixed once the read is published. */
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
  const set = columns(patch);
  // A published read takes a price, or the mark for adults, only from a leader who could have published it with one.
  if (read.publishedAt && (set.priceCents || set.adultsOnly)) {
    requirePublishable(await publishNeeds(db, { ...read, ...set }, billing));
  }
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

export type PublishNeed = "book" | "chapters" | "payouts" | "adult" | "not_in_select";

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
  const published = (await clubsRepo.updateClub(db, readId, { publishedAt: now })) ?? read;
  // A book club's read seats its members as it is made, so publishing is when they hear of it.
  if (published.clubId && !published.priceCents) {
    for (const userId of await clubsRepo.listActiveMemberIds(db, readId, actor.userId)) {
      await emit(db, "read.seat.confirmed", { userId }, { readId, readTitle: read.name });
    }
  }
  return published;
}

async function running(db: Db, actor: EventActor, readId: string): Promise<Read> {
  const read = await requireLeader(db, readId, actor.userId);
  if (read.isWriter) throw domainErrors.notFound("Read not found.");
  if (!read.publishedAt) throw domainErrors.conflict("This read is still a draft.");
  if (read.cancelledAt) throw domainErrors.conflict("This read was canceled.");
  return read;
}

/** The leader ends the read. Its seats keep the text, notes and talk; monthly seats stop charging. */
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
 * Canceled: nothing more opens. Every seat that ends, ends here and at once: each paid seat (its unopened share goes back) and
 * everyone still waiting for one. A free seat keeps what had opened, read only. The leader's own seat stays.
 */
export async function cancelRead(
  db: Db,
  actor: EventActor,
  readId: string,
  billing: SeatBilling,
  now = new Date(),
): Promise<{ read: Read; refunds: number; ended: string[] }> {
  const read = await requireLeader(db, readId, actor.userId);
  if (!read.publishedAt) throw domainErrors.conflict("This read is still a draft.");
  const paid = !!read.priceCents && read.priceKind !== "group";
  if (read.cancelledAt) {
    // Asked again: the refunds Stripe could not make the first time are made now, and the seats that ended are said again.
    const refunds = await billing.closeReadBilling(readId, "canceled");
    const rows = await db
      .select({ userId: clubMembers.userId })
      .from(clubMembers)
      .where(and(eq(clubMembers.clubId, readId), eq(clubMembers.status, "ended")));
    return { read, refunds, ended: rows.map((r) => r.userId) };
  }
  const canceled = await clubsRepo.updateClub(db, readId, { cancelledAt: now });
  await readsRepo.moveUnopened(db, readId, now, null);
  const told = await clubsRepo.listActiveMemberIds(db, readId, read.creatorId);
  const ended = await readsRepo.endSeats(
    db,
    readId,
    paid ? [...SEATED, ...WAITING] : WAITING,
    read.creatorId,
  );
  // Readers are told before Stripe is asked, so a fault at Stripe never leaves them untold.
  const recipientIds = told.filter((id) => id !== actor.userId);
  if (recipientIds.length > 0) {
    const payload = { recipientIds, readId, readTitle: read.name, refunded: paid };
    await emit(db, "read.canceled", actor, payload);
  }
  const refunds = await billing.closeReadBilling(readId, "canceled");
  return { read: canceled ?? read, refunds, ended };
}

export async function rotateInviteCode(db: Db, actor: EventActor, readId: string): Promise<string> {
  await requireLeader(db, readId, actor.userId);
  return clubsRepo.rotateJoinCode(db, readId);
}

/**
 * The statements that move a read whole to a new leader. `leaving` is an account being deleted: then everything the old leader
 * started in the read moves too, so one person going never deletes everyone else's talk. Otherwise the chapter threads move alone.
 */
export function handOverStatements(
  db: Db,
  read: Pick<Read, "id" | "name">,
  fromId: string,
  toId: string,
  leaving: boolean,
): BatchItem<"sqlite">[] {
  const inRead = (t: { clubId: SQLiteColumn }) => eq(t.clubId, read.id);
  const now = new Date();
  return [
    db.update(clubs).set({ creatorId: toId, updatedAt: now }).where(eq(clubs.id, read.id)),
    db
      .update(clubMembers)
      .set({ role: "moderator" })
      .where(and(inRead(clubMembers), eq(clubMembers.userId, fromId))),
    db
      .update(clubMembers)
      .set({ role: "owner", status: "active", payBy: null })
      .where(and(inRead(clubMembers), eq(clubMembers.userId, toId))),
    db
      .update(clubThreads)
      .set({ authorId: toId })
      .where(
        and(
          inRead(clubThreads),
          eq(clubThreads.authorId, fromId),
          leaving ? undefined : isNotNull(clubThreads.chapterId),
        ),
      ),
    ...(leaving
      ? [
          db
            .update(clubPolls)
            .set({ createdBy: toId })
            .where(and(inRead(clubPolls), eq(clubPolls.createdBy, fromId))),
          db
            .update(clubMeetings)
            .set({ createdBy: toId })
            .where(and(inRead(clubMeetings), eq(clubMeetings.createdBy, fromId))),
        ]
      : []),
    db.insert(notifications).values({
      userId: toId,
      type: "club_ownership",
      title: `You now lead ${read.name}`,
      body: leaving
        ? "Its leader deleted their account and handed the read to you."
        : "Its leader handed the read to you.",
      data: { clubId: read.id },
    }),
  ];
}

/** Who may take a read over: a seat, and for a read with a price a co-leader who can be paid. Never for the leader's own release. */
export async function canTakeOver(
  db: Db,
  read: Read,
  seat: { userId: string; status: string; role: string } | null,
  billing: SeatBilling,
): Promise<"ok" | "no_seat" | "own_release" | "writer" | "payouts"> {
  if (!seat || seat.userId === read.creatorId || !isActiveMember(seat.status)) return "no_seat";
  if (read.isWriter) return "own_release";
  if (read.currentBookId) {
    const [book] = await db
      .select({ sourceType: books.sourceType, addedBy: books.addedBy })
      .from(books)
      .where(eq(books.id, read.currentBookId));
    const release = !!book && bookKind(book) === "release";
    if (release && book.addedBy === read.creatorId) return "own_release";
    // Its leader's reads open the text, so the writer leading this one would give the whole book to everyone in it.
    if (release && book.addedBy === seat.userId) return "writer";
  }
  if (!read.priceCents) return "ok";
  const paid = canModerate(seat.role as "member") && (await billing.payoutsEnabled(seat.userId));
  return paid ? "ok" : "payouts";
}

export async function handOverRead(
  db: Db,
  actor: EventActor,
  readId: string,
  toUserId: string,
  billing: SeatBilling,
): Promise<Read> {
  const read = await requireLeader(db, readId, actor.userId);
  const seat = await clubsRepo.getMembership(db, readId, toUserId);
  const answer = await canTakeOver(db, read, seat, billing);
  if (answer === "no_seat") throw domainErrors.validation("Pick someone with a seat in this read.");
  if (answer === "own_release") {
    throw domainErrors.conflict("A read of your own release cannot be handed over.");
  }
  if (answer === "writer")
    throw domainErrors.conflict("A read cannot be handed to the writer of its book.");
  if (answer === "payouts") {
    throw domainErrors.payoutsRequired(
      "A read with a price can only go to a co-leader who has set up payouts.",
    );
  }
  const stmts = handOverStatements(db, read, actor.userId, toUserId, false);
  await db.batch(stmts as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  await billing.leaderChanged(readId, toUserId);
  return requireClub(db, readId);
}

/** "Start the next read with these people": a draft with this read's settings, and an invitation for every seat. */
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
      ...(from.pace && { pace: from.pace }),
      ...(from.maxMembers && { seatLimit: from.maxMembers }),
    },
    people,
  );
}

export * from "./read-schedule";
