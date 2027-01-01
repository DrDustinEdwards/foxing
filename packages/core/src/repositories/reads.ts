// A read's chapters and its seats: data access only. The read is a row of `clubs`, a seat a row of `club_members`
// (repositories/clubs.ts holds the reads of those two tables that the polls, meetings and talk share).
import type { BatchItem } from "drizzle-orm/batch";
import {
  and,
  asc,
  count,
  countDistinct,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  isNotNull,
  max,
  min,
  ne,
  not,
  notInArray,
  sql,
  type SQL,
} from "drizzle-orm";
import { insertChunks, type Db, inList, notInList } from "../db";
import { OVER, SEATED } from "../domain/membership";
import {
  bookChapters,
  clubMembers,
  clubs,
  orders,
  readChapters,
  readerChapters,
  reports,
} from "../schema";
import { isBookClub } from "./clubs";
import { forLeadersOf } from "./safety";

/** The chapters in a read, in the read's order, each with its book chapter's title and whether its text is ready. */
export function listReadChapters(db: Db, readId: string) {
  return db
    .select({
      chapterId: readChapters.chapterId,
      opensAt: readChapters.opensAt,
      intro: readChapters.intro,
      threadId: readChapters.threadId,
      title: bookChapters.title,
      status: bookChapters.status,
      bookPosition: bookChapters.position,
    })
    .from(readChapters)
    .innerJoin(bookChapters, eq(bookChapters.id, readChapters.chapterId))
    .where(eq(readChapters.clubId, readId))
    .orderBy(asc(readChapters.position));
}

export type ReadSpan = { first: Date | null; last: Date | null; count: number; dated: number };

/** Per read: how many chapters it has, how many have a date, and when its first and last dated ones open. */
export async function chapterSpans(db: Db, readIds: string[]): Promise<Map<string, ReadSpan>> {
  if (readIds.length === 0) return new Map();
  const rows = await db
    .select({
      readId: readChapters.clubId,
      first: min(readChapters.opensAt),
      last: max(readChapters.opensAt),
      count: count(),
      dated: count(readChapters.opensAt),
    })
    .from(readChapters)
    .where(inList(readChapters.clubId, readIds))
    .groupBy(readChapters.clubId);
  return new Map(rows.map((r) => [r.readId, r]));
}

/**
 * Replaces the read's chapter list: rows left out go, the rest take their new place and date. Intros and threads stay. With `bookId`,
 * only that book's chapters are replaced: a writer's page holds the chapters of several.
 */
export async function writeSchedule(
  db: Db,
  readId: string,
  rows: { chapterId: string; opensAt: Date | null }[],
  bookId?: string,
  /** What must land with the schedule or not at all. */
  also: BatchItem<"sqlite">[] = [],
): Promise<void> {
  const keep = rows.map((r) => r.chapterId);
  const now = new Date();
  const values = rows.map((r, position) => ({ clubId: readId, ...r, position, updatedAt: now }));
  const dropped = db
    .delete(readChapters)
    .where(
      and(
        eq(readChapters.clubId, readId),
        notInList(readChapters.chapterId, keep),
        bookId
          ? inArray(
              readChapters.chapterId,
              db
                .select({ id: bookChapters.id })
                .from(bookChapters)
                .where(eq(bookChapters.bookId, bookId)),
            )
          : undefined,
      ),
    );
  await db.batch([
    dropped,
    ...insertChunks(values, (some) =>
      db
        .insert(readChapters)
        .values(some)
        .onConflictDoUpdate({
          target: [readChapters.clubId, readChapters.chapterId],
          set: {
            position: sql`excluded.position`,
            opensAt: sql`excluded.opens_at`,
            updatedAt: now,
          },
        }),
    ),
    ...also,
  ]);
}

export async function setReadChapter(
  db: Db,
  readId: string,
  chapterId: string,
  patch: { intro?: string | null; opensAt?: Date | null },
): Promise<void> {
  await db
    .update(readChapters)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(readChapters.clubId, readId), eq(readChapters.chapterId, chapterId)));
}

/** Takes the date away from every chapter that has not opened yet: a canceled read opens nothing more. */
export async function dropUnopenedDates(db: Db, readId: string, now: Date) {
  await db
    .update(readChapters)
    .set({ opensAt: null, updatedAt: now })
    .where(and(eq(readChapters.clubId, readId), gt(readChapters.opensAt, now)));
}

/** Ends every seat in one of `statuses`, the leader's apart. */
export async function endSeats(
  db: Db,
  readId: string,
  statuses: readonly string[],
  leaderId: string,
): Promise<void> {
  await db
    .update(clubMembers)
    .set({
      status: "ended",
      role: "member",
      payBy: null,
      shareEmail: false,
      shareEmailAt: null,
      seesMoney: false,
    })
    .where(
      and(
        eq(clubMembers.clubId, readId),
        inArray(clubMembers.status, [...statuses]),
        ne(clubMembers.userId, leaderId),
      ),
    );
}

/** The ids of the reads and clubs a person has a seat in, for a list that leaves their own out. */
export const seatedIn = (db: Db, userId: string) =>
  db
    .select({ id: clubMembers.clubId })
    .from(clubMembers)
    .where(and(eq(clubMembers.userId, userId), notInArray(clubMembers.status, [...OVER])));

/** A person's seats that are not over, newest first, each with its read. */
export function listSeatsForUser(db: Db, userId: string) {
  return db
    .select({ seat: clubMembers, read: clubs })
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .where(
      and(
        eq(clubMembers.userId, userId),
        notInArray(clubMembers.status, [...OVER]),
        isNull(clubs.deletedAt),
      ),
    )
    .orderBy(sql`${clubs.updatedAt} DESC`);
}

/** How many unfinished reads a person leads and how many they sit in: the two limits a person has. A book club is not a read. */
export async function countOpenReads(db: Db, userId: string) {
  const rows = await db
    .select({ leads: sql<number>`${clubs.creatorId} = ${userId}`, n: count() })
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .where(
      and(
        eq(clubMembers.userId, userId),
        eq(clubs.isWriter, false),
        inArray(clubMembers.status, SEATED),
        not(isBookClub as SQL),
        isNull(clubs.finishedAt),
        isNull(clubs.cancelledAt), // codespell:ignore
        isNull(clubs.deletedAt),
      ),
    )
    .groupBy(sql`1`);
  const of = (leads: number) => rows.find((r) => Number(r.leads) === leads)?.n ?? 0;
  return { leading: of(1), joined: of(0) };
}

export async function countByStatus(db: Db, readId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ status: clubMembers.status, n: count() })
    .from(clubMembers)
    .where(eq(clubMembers.clubId, readId))
    .groupBy(clubMembers.status);
  return new Map(rows.map((r) => [r.status, r.n]));
}

export async function countOpenReports(db: Db, readId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(reports).where(forLeadersOf(readId));
  return row?.n ?? 0;
}

/** Per chapter: how many of the read's seats have finished it. */
export async function finishedCounts(db: Db, readId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({
      chapterId: readerChapters.chapterId,
      n: sql<number>`count(DISTINCT ${readerChapters.userId})`,
    })
    .from(readerChapters)
    .innerJoin(readChapters, eq(readChapters.chapterId, readerChapters.chapterId))
    .innerJoin(
      clubMembers,
      and(eq(clubMembers.clubId, readId), eq(clubMembers.userId, readerChapters.userId)),
    )
    .where(
      and(
        eq(readChapters.clubId, readId),
        isNotNull(readerChapters.finishedAt),
        inArray(clubMembers.status, SEATED),
      ),
    )
    .groupBy(readerChapters.chapterId);
  return new Map(rows.map((r) => [r.chapterId, Number(r.n)]));
}

export type ChapterRecord = {
  reachedAt: Date | null;
  finishedAt: Date | null;
  revealedAt: Date | null;
};

/** One person's record of each chapter of a book, over every trip: the earliest time each thing happened. */
export async function chapterRecords(
  db: Db,
  userId: string,
  bookId: string,
): Promise<Map<string, ChapterRecord>> {
  const rows = await db
    .select({
      chapterId: readerChapters.chapterId,
      reachedAt: min(readerChapters.reachedAt),
      finishedAt: min(readerChapters.finishedAt),
      revealedAt: min(readerChapters.revealedAt),
    })
    .from(readerChapters)
    .where(and(eq(readerChapters.userId, userId), eq(readerChapters.bookId, bookId)))
    .groupBy(readerChapters.chapterId);
  return new Map(rows.map((r) => [r.chapterId, r]));
}

/** Per person in a read: chapters finished and when the last one was. */
export async function progressByPerson(db: Db, readId: string, userIds: string[]) {
  if (userIds.length === 0) return new Map<string, { finished: number; last: Date | null }>();
  const rows = await db
    .select({
      userId: readerChapters.userId,
      finished: countDistinct(readerChapters.chapterId),
      last: max(readerChapters.finishedAt),
    })
    .from(readerChapters)
    .innerJoin(readChapters, eq(readChapters.chapterId, readerChapters.chapterId))
    .where(
      and(
        eq(readChapters.clubId, readId),
        inList(readerChapters.userId, userIds),
        isNotNull(readerChapters.finishedAt),
      ),
    )
    .groupBy(readerChapters.userId);
  return new Map(rows.map(({ userId, ...r }) => [userId, r]));
}

/** How many of a book's chapters this person has finished; with `read`, only that read's chapters, finished since then. */
export async function chaptersFinished(
  db: Db,
  userId: string,
  bookId: string,
  read?: { readId: string; since: Date },
): Promise<number> {
  const ofRead = read && [
    gte(readerChapters.finishedAt, read.since),
    inArray(
      readerChapters.chapterId,
      db
        .select({ id: readChapters.chapterId })
        .from(readChapters)
        .where(eq(readChapters.clubId, read.readId)),
    ),
  ];
  const [row] = await db
    .select({ n: sql<number>`count(distinct ${readerChapters.chapterId})` })
    .from(readerChapters)
    .where(
      and(
        eq(readerChapters.userId, userId),
        eq(readerChapters.bookId, bookId),
        isNotNull(readerChapters.finishedAt),
        ...(ofRead ?? []),
      ),
    );
  return row?.n ?? 0;
}

/**
 * Before their account is deleted, on each seat this reader paid for: the chapters of its read finished since the payment, as
 * `chaptersFinished` counts them. The refund rule needs it if the read is canceled later.
 */
export const countFinishedStmt = (db: Db, userId: string) =>
  db
    .update(orders)
    .set({
      chaptersFinished: sql`(SELECT count(DISTINCT c.chapter_id) FROM reader_chapters c
        JOIN read_chapters r ON r.chapter_id = c.chapter_id AND r.club_id = orders.club_id
        WHERE c.user_id = orders.user_id
          AND c.finished_at >= (SELECT max(p.paid_at) FROM order_payments p WHERE p.order_id = orders.id))`,
    })
    .where(and(eq(orders.userId, userId), eq(orders.kind, "seat")));
