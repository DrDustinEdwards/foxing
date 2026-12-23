// What the people in a read see of each other's reading: how many have finished a chapter, how much talk waits behind one they have
// not finished, each other's place (only of those who share their progress, Settings), and the ratings they chose to share.
import type * as W from "@foxing/types";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { chunked, type Db } from "../db";
import { SEATED } from "../domain/membership";
import { getProfileSummaries } from "../repositories/profiles";
import * as readsRepo from "../repositories/reads";
import { notBlocked } from "../repositories/safety";
import {
  annotations,
  clubMembers,
  clubPosts,
  clubThreads,
  clubs,
  diaryEntries,
  profiles,
  readChapters,
  readThroughs,
  userBooks,
} from "../schema";
import { isPublicPref } from "./visibility";

/** For each chapter of the read, the posts and shared notes that stand in its talk: a count only, never who or what. */
export async function talkCounts(db: Db, readId: string): Promise<Map<string, number>> {
  const [posts, notes] = await Promise.all([
    db
      .select({ chapterId: clubThreads.chapterId, n: sql<number>`count(*)` })
      .from(clubPosts)
      .innerJoin(clubThreads, eq(clubThreads.id, clubPosts.threadId))
      .where(
        and(
          eq(clubThreads.clubId, readId),
          isNotNull(clubThreads.chapterId),
          eq(clubPosts.isRemoved, false),
          isNull(clubPosts.heldAt),
        ),
      )
      .groupBy(clubThreads.chapterId),
    db
      .select({ chapterId: annotations.chapterId, n: sql<number>`count(*)` })
      .from(annotations)
      .where(
        and(
          eq(annotations.clubId, readId),
          isNotNull(annotations.chapterId),
          isNull(annotations.removedAt),
          isNull(annotations.heldAt),
        ),
      )
      .groupBy(annotations.chapterId),
  ]);
  const out = new Map<string, number>();
  for (const row of [...posts, ...notes])
    if (row.chapterId) out.set(row.chapterId, (out.get(row.chapterId) ?? 0) + Number(row.n));
  return out;
}

/**
 * The place of each of these people in the read, for another reader to see: only people whose progress is public, and the viewer's
 * own. A book put down ("stopped") and a second trip through it ("again") come with it, and with nothing else.
 */
export async function sharedProgress(
  db: Db,
  readId: string,
  userIds: string[],
  viewerId: string,
): Promise<Map<string, W.SharedProgress>> {
  const out = new Map<string, W.SharedProgress>();
  const [read] = await db
    .select({ bookId: clubs.currentBookId })
    .from(clubs)
    .where(eq(clubs.id, readId));
  if (!read?.bookId || userIds.length === 0) return out;
  const bookId = read.bookId;
  const prefs = await db
    .select({ id: profiles.id, visibility: profiles.visibility })
    .from(profiles)
    .where(inArray(profiles.id, userIds));
  const sharing = prefs
    .filter((p) => p.id === viewerId || isPublicPref(p.visibility?.progress))
    .map((p) => p.id);
  if (sharing.length === 0) return out;
  const [[{ of }], finished, shelves, trips] = await Promise.all([
    db
      .select({ of: sql<number>`count(*)` })
      .from(readChapters)
      .where(eq(readChapters.clubId, readId)),
    readsRepo.progressByPerson(db, readId, sharing),
    db
      .select({ userId: userBooks.userId, status: userBooks.status })
      .from(userBooks)
      .where(and(eq(userBooks.bookId, bookId), inArray(userBooks.userId, sharing))),
    db
      .select({ userId: readThroughs.userId, n: sql<number>`count(*)` })
      .from(readThroughs)
      .where(and(eq(readThroughs.bookId, bookId), inArray(readThroughs.userId, sharing)))
      .groupBy(readThroughs.userId),
  ]);
  const stopped = new Set(shelves.filter((s) => s.status === "abandoned").map((s) => s.userId));
  const again = new Set(trips.filter((t) => Number(t.n) > 1).map((t) => t.userId));
  for (const id of sharing)
    out.set(id, {
      finished: finished.get(id)?.finished ?? 0,
      of: Number(of),
      stopped: stopped.has(id),
      again: again.has(id),
    });
  return out;
}

/** Has this reader finished the read's book: every chapter of the read, or the book marked finished on their shelf. */
async function finishedBook(db: Db, readId: string, bookId: string, userId: string) {
  const [[{ of }], mine, [shelf]] = await Promise.all([
    db
      .select({ of: sql<number>`count(*)` })
      .from(readChapters)
      .where(eq(readChapters.clubId, readId)),
    readsRepo.progressByPerson(db, readId, [userId]),
    db
      .select({ status: userBooks.status })
      .from(userBooks)
      .where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, bookId))),
  ]);
  return (
    shelf?.status === "finished" || (Number(of) > 0 && (mine.get(userId)?.finished ?? 0) >= of)
  );
}

/**
 * GET /reads/:id/ratings, for a seat: the ratings its readers chose to share with the read. The count is everyone's to see; the
 * average and each rating wait until the viewer has finished the book, or asks (`show`), so nobody's opinion gets ahead of theirs.
 */
export async function readRatings(
  db: Db,
  read: { id: string; currentBookId: string | null },
  viewerId: string,
  show = false,
): Promise<W.ReadRatings> {
  const bookId = read.currentBookId;
  if (!bookId) return { mine: null, shared: false, finished: false, count: 0, open: null };
  const rows: { userId: string; ratingHalf: number | null; clubId: string | null }[] = [];
  const seats = await db
    .select({ userId: clubMembers.userId })
    .from(clubMembers)
    .where(
      and(
        eq(clubMembers.clubId, read.id),
        inArray(clubMembers.status, SEATED),
        notBlocked(db, viewerId, clubMembers.userId),
      ),
    );
  for (const chunk of chunked(seats.map((s) => s.userId)))
    rows.push(
      ...(await db
        .select({
          userId: diaryEntries.userId,
          ratingHalf: diaryEntries.ratingHalf,
          clubId: diaryEntries.clubId,
        })
        .from(diaryEntries)
        .where(
          and(
            eq(diaryEntries.bookId, bookId),
            inArray(diaryEntries.userId, chunk),
            isNotNull(diaryEntries.ratingHalf),
          ),
        )
        .orderBy(diaryEntries.logDate, diaryEntries.updatedAt)),
    );
  // A reader's latest rating of the book is the one that counts.
  const latest = new Map(rows.map((r) => [r.userId, r]));
  const mine = latest.get(viewerId);
  const shared = [...latest.values()].filter((r) => r.clubId === read.id && r.ratingHalf != null);
  const finished = await finishedBook(db, read.id, bookId, viewerId);
  const people =
    finished || show
      ? await getProfileSummaries(
          db,
          shared.map((r) => r.userId),
        )
      : null;
  return {
    mine: mine?.ratingHalf ?? null,
    shared: mine?.clubId === read.id,
    finished,
    count: shared.length,
    open: people && {
      averageHalf:
        shared.length > 0
          ? Math.round((shared.reduce((n, r) => n + (r.ratingHalf ?? 0), 0) / shared.length) * 10) /
            10
          : null,
      ratings: shared.map((r) => ({
        person: people.get(r.userId) ?? null,
        ratingHalf: r.ratingHalf ?? 0,
      })),
    },
  };
}
