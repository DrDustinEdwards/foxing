// A read's own life: draft, published, finished or canceled, with its schedule and its leader. A read is a row of `clubs`. Its
// state is worked out from its dates and never stored. Seats are in seats.ts; who may see what is read-gate.ts.
import type { ReadState } from "@foxing/types";
import { and, eq, isNotNull } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { chunked, rowsPerInsert, type Db } from "../db";
import { type EventActor } from "../events";
import * as clubsRepo from "../repositories/clubs";
import { getProfileById } from "../repositories/profiles";
import * as readsRepo from "../repositories/reads";
import type { ChapterSpan } from "../repositories/reads";
import {
  books,
  clubMeetings,
  clubMembers,
  clubPolls,
  clubThreads,
  clubs,
  notifications,
} from "../schema";
import type { UpdateReadInput } from "../validators/reads";
import type { z } from "zod";
import type { createReadInput } from "../validators/reads";
import { requireClub, requireLeader, requireModerator, type SeatBilling } from "./club-guards";
import { domainErrors } from "./errors";
import { canModerate, isActiveMember } from "./membership";
import { isReleaseSlug } from "./read-gate";

type Read = clubsRepo.Club;
type Dates = Pick<Read, "publishedAt" | "finishedAt" | "cancelledAt" | "selfPaced">;

/** A person leads at most this many unfinished reads. */
export const LEADING_LIMIT = 20;
/** A scheduled read finishes by itself this long after its last chapter opens. */
const FINISHES_AFTER_MS = 14 * 86_400_000;

export function readState(read: Dates, span: ChapterSpan | undefined, nowMs: number): ReadState {
  if (read.cancelledAt) return "cancelled"; // codespell:ignore
  if (!read.publishedAt) return "draft";
  if (read.finishedAt) return "finished";
  if (read.selfPaced) return "running";
  if (span?.last && span.last.getTime() + FINISHES_AFTER_MS <= nowMs) return "finished";
  return span?.first && span.first.getTime() <= nowMs ? "running" : "open";
}

/** People may join while a read is open or running, and a finished one only when it is self-paced. */
export function isJoinable(read: Dates, state: ReadState): boolean {
  return state === "open" || state === "running" || (state === "finished" && read.selfPaced);
}

/** A read's book is a classic, a listing, or the leader's own release. An upload is its uploader's alone and never a read's book. */
async function usableBook(db: Db, userId: string, bookId: string): Promise<void> {
  const [book] = await db
    .select({
      slug: books.slug,
      sourceType: books.sourceType,
      addedBy: books.addedBy,
      withdrawnAt: books.withdrawnAt,
    })
    .from(books)
    .where(eq(books.id, bookId));
  const release = !!book && isReleaseSlug(book.slug);
  if (!book || book.sourceType === "upload" || (release && book.addedBy !== userId)) {
    throw domainErrors.notFound("Book not found.");
  }
  if (book.withdrawnAt) throw domainErrors.conflict("That book has been withdrawn.");
}

function columns(input: UpdateReadInput): Partial<typeof clubs.$inferInsert> {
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

/** The leader changes anything; a co-leader the about text only. The book is fixed once the read is published. */
export async function updateRead(
  db: Db,
  actor: EventActor,
  readId: string,
  patch: UpdateReadInput,
): Promise<Read> {
  const read = await requireClub(db, readId);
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
  return (await clubsRepo.updateClub(db, readId, columns(patch))) ?? read;
}

/** A draft can be deleted; a published read can only be finished or canceled. */
export async function deleteRead(db: Db, actor: EventActor, readId: string): Promise<void> {
  const read = await requireLeader(db, readId, actor.userId);
  if (read.publishedAt) {
    throw domainErrors.conflict("A published read can only be finished or canceled.");
  }
  await clubsRepo.deleteClub(db, readId);
}

export type PublishNeed = "book" | "chapters" | "payouts" | "adult";

/** What publishing still needs: a book, one chapter or more and, for a price, a leader of 18 or over who can be paid. */
export async function publishNeeds(db: Db, read: Read, billing: SeatBilling) {
  const needs: PublishNeed[] = [];
  if (!read.currentBookId) needs.push("book");
  const chapters = (await readsRepo.chapterSpans(db, [read.id])).get(read.id)?.count ?? 0;
  if (chapters === 0) needs.push("chapters");
  if (read.priceCents) {
    if (!(await billing.payoutsEnabled(read.creatorId))) needs.push("payouts");
    if (!(await getProfileById(db, read.creatorId))?.adultConfirmedAt) needs.push("adult");
  }
  return needs;
}

export async function publishRead(
  db: Db,
  actor: EventActor,
  readId: string,
  billing: SeatBilling,
  now = new Date(),
): Promise<Read> {
  const read = await requireLeader(db, readId, actor.userId);
  if (read.publishedAt) return read;
  const needs = await publishNeeds(db, read, billing);
  if (needs.includes("book")) throw domainErrors.validation("Choose the read's book first.");
  if (needs.includes("chapters")) throw domainErrors.validation("Add a chapter to the read first.");
  if (needs.includes("adult")) throw domainErrors.adultRequired();
  if (needs.includes("payouts")) {
    throw domainErrors.payoutsRequired("Set up payouts before you publish a read with a price.");
  }
  return (await clubsRepo.updateClub(db, readId, { publishedAt: now })) ?? read;
}

async function running(db: Db, actor: EventActor, readId: string): Promise<Read> {
  const read = await requireLeader(db, readId, actor.userId);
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
  if (read.finishedAt) return read;
  const finished = await clubsRepo.updateClub(db, readId, { finishedAt: now });
  await billing.closeReadBilling(readId, "finished");
  return finished ?? read;
}

/** Canceled: nothing more opens, paid seats get their unopened share back, and free seats keep what had opened. */
export async function cancelRead(
  db: Db,
  actor: EventActor,
  readId: string,
  billing: SeatBilling,
  now = new Date(),
): Promise<{ read: Read; refunds: number }> {
  const read = await running(db, actor, readId);
  const canceled = await clubsRepo.updateClub(db, readId, { cancelledAt: now });
  await readsRepo.moveUnopened(db, readId, now, null);
  return { read: canceled ?? read, refunds: await billing.closeReadBilling(readId, "canceled") };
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
      .set({ role: "owner" })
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
): Promise<"ok" | "no_seat" | "own_release" | "payouts"> {
  if (!seat || seat.userId === read.creatorId || !isActiveMember(seat.status)) return "no_seat";
  if (read.currentBookId) {
    const [book] = await db
      .select({ slug: books.slug })
      .from(books)
      .where(eq(books.id, read.currentBookId));
    if (book && isReleaseSlug(book.slug)) return "own_release";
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
  if (answer === "payouts") {
    throw domainErrors.payoutsRequired(
      "A read with a price can only go to a co-leader who has set up payouts.",
    );
  }
  const stmts = handOverStatements(db, read, actor.userId, toUserId, false);
  await db.batch(stmts as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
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
      ...(from.pace && { pace: from.pace }),
      ...(from.maxMembers && { seatLimit: from.maxMembers }),
    },
    people,
  );
}

export * from "./read-schedule";
