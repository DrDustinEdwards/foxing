// A read's chapters and its seats: data access only. The read is a row of `clubs`, a seat a row of `club_members`
// (repositories/clubs.ts holds the reads of those two tables that the polls, meetings and talk share).
import { notInList } from "@dustinedwards/site-runtime/d1";
import {
  and,
  asc,
  count,
  eq,
  gt,
  inArray,
  isNull,
  isNotNull,
  max,
  min,
  ne,
  notInArray,
  sql,
} from "drizzle-orm";
import { chunked, rowsPerInsert, type Db } from "../db";
import { SEATED } from "../domain/membership";
import {
  bookChapters,
  clubMembers,
  clubs,
  clubPosts,
  readChapters,
  readerChapters,
  reports,
} from "../schema";
import { forLeadersOf } from "./safety";

export type ReadChapterRow = Awaited<ReturnType<typeof listReadChapters>>[number];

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

export type ChapterSpan = { first: Date | null; last: Date | null; count: number; dated: number };

/** Per read: how many chapters it has, how many have a date, and when its first and last dated ones open. */
export async function chapterSpans(db: Db, readIds: string[]): Promise<Map<string, ChapterSpan>> {
  const spans = new Map<string, ChapterSpan>();
  for (const chunk of chunked([...new Set(readIds)])) {
    const rows = await db
      .select({
        readId: readChapters.clubId,
        first: min(readChapters.opensAt),
        last: max(readChapters.opensAt),
        count: count(),
        dated: count(readChapters.opensAt),
      })
      .from(readChapters)
      .where(inArray(readChapters.clubId, chunk))
      .groupBy(readChapters.clubId);
    for (const r of rows) spans.set(r.readId, r);
  }
  return spans;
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
): Promise<void> {
  const keep = rows.map((r) => r.chapterId);
  const now = new Date();
  const values = rows.map((r, position) => ({ clubId: readId, ...r, position, updatedAt: now }));
  await db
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
  const step = rowsPerInsert(7);
  for (let i = 0; i < values.length; i += step) {
    await db
      .insert(readChapters)
      .values(values.slice(i, i + step))
      .onConflictDoUpdate({
        target: [readChapters.clubId, readChapters.chapterId],
        set: {
          position: sql`excluded.position`,
          opensAt: sql`excluded.opens_at`,
          updatedAt: now,
        },
      });
  }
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

/** Moves every chapter that has not opened yet. `days` null takes their dates away (a canceled read opens nothing more). */
export async function moveUnopened(db: Db, readId: string, now: Date, days: number | null) {
  await db
    .update(readChapters)
    .set({
      opensAt: days === null ? null : sql`${readChapters.opensAt} + ${days * 86_400_000}`,
      updatedAt: now,
    })
    .where(and(eq(readChapters.clubId, readId), gt(readChapters.opensAt, now)));
}

/** Ends every seat in one of `statuses`, the leader's apart, and says whose they were. */
export async function endSeats(
  db: Db,
  readId: string,
  statuses: readonly string[],
  leaderId: string,
): Promise<string[]> {
  const rows = await db
    .update(clubMembers)
    .set({ status: "ended", role: "member", payBy: null, shareEmail: false, shareEmailAt: null })
    .where(
      and(
        eq(clubMembers.clubId, readId),
        inArray(clubMembers.status, [...statuses]),
        ne(clubMembers.userId, leaderId),
      ),
    )
    .returning({ userId: clubMembers.userId });
  return rows.map((r) => r.userId);
}

/** A person's seats that are not over, newest first, each with its read. */
export function listSeatsForUser(db: Db, userId: string) {
  return db
    .select({ seat: clubMembers, read: clubs })
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .where(
      and(
        eq(clubMembers.userId, userId),
        notInArray(clubMembers.status, ["left", "ended", "banned"]),
        isNull(clubs.deletedAt),
      ),
    )
    .orderBy(sql`${clubs.updatedAt} DESC`);
}

/** How many unfinished reads a person leads and how many they sit in: the two limits a person has. */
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
        sql`${clubs.finishedAt} IS NULL AND ${clubs.cancelledAt} IS NULL AND ${clubs.deletedAt} IS NULL`,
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
  const out = new Map<string, { finished: number; last: Date | null }>();
  for (const chunk of chunked(userIds)) {
    const rows = await db
      .select({
        userId: readerChapters.userId,
        finished: sql<number>`count(DISTINCT ${readerChapters.chapterId})`,
        last: max(readerChapters.finishedAt),
      })
      .from(readerChapters)
      .innerJoin(readChapters, eq(readChapters.chapterId, readerChapters.chapterId))
      .where(
        and(
          eq(readChapters.clubId, readId),
          inArray(readerChapters.userId, chunk),
          isNotNull(readerChapters.finishedAt),
        ),
      )
      .groupBy(readerChapters.userId);
    for (const r of rows) out.set(r.userId, { finished: Number(r.finished), last: r.last });
  }
  return out;
}

/** How many posts each thread holds. */
export async function postCounts(db: Db, threadIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const chunk of chunked(threadIds)) {
    const rows = await db
      .select({ threadId: clubPosts.threadId, n: count() })
      .from(clubPosts)
      .where(
        and(
          inArray(clubPosts.threadId, chunk),
          eq(clubPosts.isRemoved, false),
          isNull(clubPosts.heldAt),
        ),
      )
      .groupBy(clubPosts.threadId);
    for (const r of rows) out.set(r.threadId, r.n);
  }
  return out;
}

export async function chaptersFinished(db: Db, userId: string, bookId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(distinct ${readerChapters.chapterId})` })
    .from(readerChapters)
    .where(
      and(
        eq(readerChapters.userId, userId),
        eq(readerChapters.bookId, bookId),
        isNotNull(readerChapters.finishedAt),
      ),
    );
  return row?.n ?? 0;
}
