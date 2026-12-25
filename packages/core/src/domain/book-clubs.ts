// Book clubs: a standing group that reads one book after another. A club is a published row of `clubs` with no book; each book it
// reads is a read whose `club_id` points at it, and the club's members get a seat there. The club's own seats, talk and polls are a
// read's (seats.ts, read-talk.ts) on the club's row; this file holds only what joins a club to its reads.
import { and, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { CLUB_MEMBER_CAN } from "@foxing/types";
import type * as W from "@foxing/types";
import type { z } from "zod";
import { inList, insertChunks, type Db } from "../db";
import { emit, type EventActor } from "../events";
import * as clubsRepo from "../repositories/clubs";
import { getProfileById } from "../repositories/profiles";
import * as readsRepo from "../repositories/reads";
import { books, clubMembers, clubs } from "../schema";
import type {
  createBookClubInput,
  startClubReadInput,
  updateBookClubInput,
} from "../validators/reads";
import { DAY_MS } from "../time";
import { READ_CHAPTER_LIMIT } from "../validators/reads";
import { ensureChapters } from "./chapters";
import { requireLeader, requireModerator, type SeatBilling } from "./club-guards";
import { domainErrors } from "./errors";
import { isActiveMember } from "./membership";
import { createRead, publishNeeds, publishRead, readState, updateRead } from "./reads";
import { assertAllowed } from "./word-filter";

type Row = clubsRepo.Club;

/** A club is published as it is made and never has a book of its own; a draft read with no book yet is not one. */
export const isBookClub = (
  row: Pick<Row, "publishedAt" | "currentBookId" | "clubId" | "isWriter">,
) => !!row.publishedAt && !row.currentBookId && !row.clubId && !row.isWriter;

type Own = Pick<
  z.infer<typeof updateBookClubInput>,
  "goalBooks" | "memberCan" | "rules" | "welcome" | "joinQuestions" | "adultsOnly" | "genres"
>;
/** The columns only a club has. A read's own fields go through `updateRead`. */
function ownColumns(input: Own): Partial<typeof clubs.$inferInsert> {
  const set = {
    adultsOnly: input.adultsOnly,
    goalBooks: input.goalBooks,
    memberCan: input.memberCan,
    rules: input.rules,
    welcome: input.welcome,
    joinQuestions: input.joinQuestions,
    genreTags: input.genres,
  };
  return Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined));
}

/** The words pass the filter, and the mark for adults is set only by a leader who has said they are 18 or over. */
async function assertOwn(db: Db, userId: string, input: Own) {
  assertAllowed(input.rules, input.welcome, ...(input.joinQuestions ?? []));
  if (input.adultsOnly && !(await getProfileById(db, userId))?.adultConfirmedAt)
    throw domainErrors.adultRequired();
}

/** The club's leader changes what is the club's alone: its goal, its rules, welcome and joining questions, and what members may do. */
export async function updateOwn(db: Db, actor: EventActor, clubId: string, input: Own) {
  const set = ownColumns(input);
  if (Object.keys(set).length === 0) return;
  if (!isBookClub(await requireLeader(db, clubId, actor.userId))) throw notAClub();
  await assertOwn(db, actor.userId, input);
  await clubsRepo.updateClub(db, clubId, set);
}

/** Whether every member of this club may do it, or only its leaders. A club that has not chosen lets its members do all three. */
export const memberMay = (row: Pick<Row, "memberCan">, what: W.ClubMemberCan) =>
  (row.memberCan ?? CLUB_MEMBER_CAN).includes(what);
/** The row is a book club whose members may do it. */
export const clubLets = (row: Row, what: W.ClubMemberCan) =>
  isBookClub(row) && memberMay(row, what);

const notAClub = () => domainErrors.notFound("Book club not found.");

export async function requireBookClub(db: Db, clubId: string): Promise<Row> {
  const club = await clubsRepo.getClubById(db, clubId);
  if (!club || !isBookClub(club)) throw notAClub();
  return club;
}

export async function createBookClub(
  db: Db,
  actor: EventActor,
  input: z.infer<typeof createBookClubInput>,
  billing: SeatBilling,
): Promise<Row> {
  assertAllowed(input.name, input.about);
  await assertOwn(db, actor.userId, input);
  const club = await clubsRepo.createClub(db, actor.userId, {
    ...ownColumns(input),
    name: input.name,
    description: input.about,
    visibility: input.visibility,
    memberApproval: input.memberApproval,
    publishedAt: new Date(),
  });
  if (!input.price) return club;
  // Dues are a read's price on the club's row, set under the same rule; a leader who may not charge gets no club left behind.
  try {
    return await updateRead(db, actor, club.id, { price: input.price }, billing);
  } catch (err) {
    await clubsRepo.deleteClub(db, club.id);
    throw err;
  }
}

/** Each club's reads, newest first: what it is reading, what it read before, and what its leaders have not published yet. */
export async function readsOfClubs(db: Db, clubIds: string[], nowMs = Date.now()) {
  const rows = await db
    .select()
    .from(clubs)
    .where(and(inList(clubs.clubId, clubIds), isNull(clubs.cancelledAt)))
    .orderBy(desc(clubs.createdAt));
  const spans = await readsRepo.chapterSpans(
    db,
    rows.map((r) => r.id),
  );
  const finished = (r: Row) => readState(r, spans.get(r.id), nowMs) === "finished";
  return clubIds.map((clubId) => {
    const own = rows.filter((r) => r.clubId === clubId);
    return {
      reading: own.filter((r) => r.publishedAt && !finished(r)),
      before: own.filter((r) => r.publishedAt && finished(r)),
      drafts: own.filter((r) => !r.publishedAt),
    };
  });
}

export const clubReads = async (db: Db, clubId: string, nowMs?: number) =>
  (await readsOfClubs(db, [clubId], nowMs))[0];

/** Whether the person is a member of the club a read belongs to. A read on its own belongs to none. */
export async function isClubMember(db: Db, read: Pick<Row, "clubId">, userId: string) {
  if (!read.clubId) return false;
  return isActiveMember((await clubsRepo.getMembership(db, read.clubId, userId))?.status);
}

const isPaid = (read: Row) => !!read.priceCents;

/**
 * Seats people in a club's read: at once when it is free, invited when a seat has a price. Whoever has a seat, or was removed, stays
 * as they are. Returns the people whose seat this wrote.
 */
async function seatMembers(db: Db, read: Row, userIds: string[], now: Date): Promise<string[]> {
  const rows = userIds.map((userId) => ({
    clubId: read.id,
    userId,
    status: isPaid(read) ? "invited" : "active",
    joinedAt: isPaid(read) ? null : now,
    invitedBy: read.creatorId,
  }));
  const seated: string[] = [];
  for (const insert of insertChunks(rows, (some) =>
    db
      .insert(clubMembers)
      .values(some)
      .onConflictDoUpdate({
        target: [clubMembers.clubId, clubMembers.userId],
        set: { status: isPaid(read) ? "invited" : "active", joinedAt: isPaid(read) ? null : now },
        setWhere: inArray(clubMembers.status, ["left", "ended", "invited"]),
      })
      .returning({ userId: clubMembers.userId }),
  ))
    seated.push(...(await insert).map((row) => row.userId));
  return seated;
}

/**
 * "Pick our next book": a read inside the club, led by whoever starts it, with a seat for every member. Free and self-paced unless
 * the leader says otherwise; a self-paced one takes the book's chapters and is published at once, and a dated one waits as a draft
 * for its schedule.
 */
export async function startClubRead(
  db: Db,
  actor: EventActor,
  clubId: string,
  input: z.infer<typeof startClubReadInput>,
  opts: { billing: Pick<SeatBilling, "payoutsEnabled">; bucket?: R2Bucket; now?: Date },
): Promise<Row> {
  const club = await requireBookClub(db, clubId);
  await requireModerator(db, clubId, actor.userId);
  const now = opts.now ?? new Date();
  const { fromPollId, ...fields } = input;
  if (fromPollId) await requirePollOption(db, clubId, fromPollId, input.bookId);
  const [book] = await db.select().from(books).where(eq(books.id, input.bookId));
  if (!book) throw domainErrors.notFound("Book not found.");
  const made = await createRead(db, actor, {
    ...fields,
    title: input.title ?? book.title,
    timezone: input.timezone ?? club.timezone,
    selfPaced: input.selfPaced ?? true,
    visibility: club.visibility as "public" | "private",
  });
  try {
    // A club for adults reads as one: each of its reads carries the mark. A poll starts one read, however many leaders press at once.
    const [read] = await db
      .update(clubs)
      .set({ clubId, fromPollId, ...(club.adultsOnly && { adultsOnly: true }) })
      .where(
        and(
          eq(clubs.id, made.id),
          fromPollId
            ? sql`NOT EXISTS (SELECT 1 FROM clubs started WHERE started.from_poll_id = ${fromPollId})`
            : undefined,
        ),
      )
      .returning();
    if (!read) throw domainErrors.conflict("This poll has already started a book.");
    await seatMembers(db, read, await clubsRepo.listActiveMemberIds(db, clubId, actor.userId), now);
    if (!read.selfPaced) return read;
    await scheduleWholeBook(db, opts.bucket, read.id, book);
    if ((await publishNeeds(db, read, opts.billing)).length > 0) return read;
  } catch (err) {
    // Nothing half made is left behind: a draft with no club, or with some of its members.
    await clubsRepo.deleteClub(db, made.id);
    throw err;
  }
  return publishRead(db, actor, made.id, opts.billing, now);
}

/** "Start this book" from a poll: the poll is this club's, it is closed and the book is one of its choices. */
async function requirePollOption(db: Db, clubId: string, pollId: string, bookId: string) {
  const poll = await clubsRepo.getPollById(db, pollId);
  if (poll?.clubId !== clubId || !(poll.options ?? []).some((o) => o.bookId === bookId))
    throw domainErrors.notFound("Poll not found.");
  if (!poll.isClosed) throw domainErrors.conflict("Close the poll first.");
}

/** A self-paced read takes every chapter of its book's body, none with a date. */
export async function scheduleWholeBook(
  db: Db,
  bucket: R2Bucket | undefined,
  readId: string,
  book: typeof books.$inferSelect,
) {
  const chapters = (await ensureChapters(db, bucket, book))
    .filter((c) => c.isBody)
    .slice(0, READ_CHAPTER_LIMIT);
  await readsRepo.writeSchedule(
    db,
    readId,
    chapters.map((c) => ({ chapterId: c.id, opensAt: null })),
  );
}

/** The club's unfinished reads, drafts included: where a member's seat follows their place in the club. */
async function openReads(db: Db, clubId: string): Promise<Row[]> {
  const { reading, drafts } = await clubReads(db, clubId);
  return [...reading, ...drafts];
}

/** A person became a member of a club: they get a seat in what it is reading. On any other row this does nothing. */
export async function memberJoined(db: Db, club: Row, userId: string, now = new Date()) {
  if (!isBookClub(club)) return;
  for (const read of await openReads(db, club.id)) {
    if (read.creatorId === userId) continue;
    const [seated] = await seatMembers(db, read, [userId], now);
    if (seated && read.publishedAt && !isPaid(read)) {
      const about = { recipientIds: [userId], readId: read.id, readTitle: read.name };
      await emit(db, "read.seat.confirmed", { userId }, about);
    }
  }
}

/** Before a member leaves or is removed: whoever leads one of the club's reads hands it over first, so no read loses its leader. */
export async function requireFreeToGo(db: Db, club: Row, userId: string): Promise<void> {
  if (!isBookClub(club)) return;
  if ((await openReads(db, club.id)).some((read) => read.creatorId === userId)) {
    throw domainErrors.conflict("They lead a read in this club. Hand that read over first.");
  }
}

/**
 * A member left a club, or was removed from it: their seat in each of its unfinished reads goes the same way. Returns the reads
 * left.
 */
export async function memberLeft(
  db: Db,
  club: Row,
  userId: string,
  to: "left" | "banned",
  billing: SeatBilling,
): Promise<string[]> {
  if (!isBookClub(club)) return [];
  const gone: string[] = [];
  for (const read of await openReads(db, club.id)) {
    const seat = await clubsRepo.getMembership(db, read.id, userId);
    if (!seat || seat.status === "banned" || seat.status === to) continue;
    // Stripe first, as for any seat that ends.
    if (isActiveMember(seat.status)) {
      if (to === "banned") await billing.refundSeat(read.id, userId);
      else await billing.stopSeatBilling(read.id, userId);
    }
    await clubsRepo.setMemberStatus(db, read.id, userId, to, {
      role: "member",
      payBy: null,
      shareEmail: false,
      shareEmailAt: null,
      ...(to === "banned" && { bannedAt: new Date() }),
    });
    gone.push(read.id);
  }
  return gone;
}

/** A closed club can be brought back for this long. */
export const RESTORE_DAYS = 30;
const RESTORE_MS = RESTORE_DAYS * DAY_MS;

/**
 * The leader closes the club. A club still reading is finished or handed on first. Its money goes back at once, which ends the seat
 * of everyone who pays dues. The row is kept, unpublished and marked closed, so nobody finds it; its other members, talk and reads stay
 * as they were for 30 days, and then it is cleared.
 */
export async function deleteBookClub(
  db: Db,
  actor: EventActor,
  clubId: string,
  billing: SeatBilling,
): Promise<void> {
  if (!isBookClub(await requireLeader(db, clubId, actor.userId))) throw notAClub();
  const { reading } = await clubReads(db, clubId);
  if (reading.length > 0) {
    throw domainErrors.conflict("Finish what the club is reading before you close the club.");
  }
  // Dues, tickets and unclaimed gifts go back by the rule, and nothing goes on charging.
  await billing.closeReadBilling(clubId, "canceled");
  await clubsRepo.updateClub(db, clubId, { deletedAt: new Date(), publishedAt: null });
}

const closedBy = (userId: string, nowMs: number) =>
  and(eq(clubs.creatorId, userId), gte(clubs.deletedAt, new Date(nowMs - RESTORE_MS)));

/** The clubs a leader closed and can still bring back, newest first. */
export function closedClubs(db: Db, userId: string, nowMs = Date.now()): Promise<Row[]> {
  return db.select().from(clubs).where(closedBy(userId, nowMs)).orderBy(desc(clubs.deletedAt));
}

/** The leader brings a closed club back: its talk, what it read and its free members. A member who paid dues joins again. */
export async function restoreBookClub(
  db: Db,
  actor: EventActor,
  clubId: string,
  nowMs = Date.now(),
): Promise<Row> {
  const [club] = await db
    .select()
    .from(clubs)
    .where(and(eq(clubs.id, clubId), closedBy(actor.userId, nowMs)));
  if (!club) throw domainErrors.notFound("Book club not found.");
  // A club is published as it is made, so that day is the one it gets back.
  return (await clubsRepo.updateClub(db, clubId, {
    deletedAt: null,
    publishedAt: club.createdAt,
  }))!;
}

/** The nightly job: a club closed more than 30 days ago goes for good. Its reads stay, each on its own. */
export async function clearClosedClubs(db: Db, nowMs = Date.now()): Promise<number> {
  return clubsRepo.deleteClubs(db, lt(clubs.deletedAt, new Date(nowMs - RESTORE_MS)));
}

/** The clubs a person is in or waiting on, newest first. */
export async function clubsOf(db: Db, userId: string) {
  const rows = await readsRepo.listSeatsForUser(db, userId);
  return rows.filter((r) => isBookClub(r.read));
}
