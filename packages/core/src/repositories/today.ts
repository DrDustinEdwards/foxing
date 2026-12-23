// What Today and the daily message are worked out from: each seat's read, its chapters with the reader's record of them on their
// current trip through the book, and what the leaders have added. Read only.
import { inList } from "@dustinedwards/site-runtime/d1";
import { and, asc, eq, gt, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import type { Db } from "../db";
import type { NotificationPrefs } from "../domain/push";
import {
  annotations,
  bookChapters,
  books,
  clubMembers,
  clubs,
  follows,
  notifications,
  profiles,
  readChapters,
  readerChapters,
  readThroughs,
} from "../schema";

/** A seat that can open the read: paid up, or behind on a payment that is still being retried. */
const SEATED = ["active", "past_due"];
/** A seat that waits on the reader: an invitation to answer or a payment to make. */
const WAITING = ["invited", "pending_payment"];
const LEADING = ["owner", "moderator"];

/** Published and neither finished nor canceled. */
const running = and(
  isNotNull(clubs.publishedAt),
  isNull(clubs.finishedAt),
  isNull(clubs.cancelledAt), // codespell:ignore
);

/** A writer's page that anyone may open. */
const openPage = and(
  eq(clubs.isWriter, true),
  eq(clubs.visibility, "public"),
  isNull(clubs.cancelledAt),
);

export type SeatRead = {
  userId: string;
  readId: string;
  slug: string | null;
  title: string;
  bookId: string | null;
  selfPaced: boolean;
  status: string;
  joinedAt: Date | null;
  notify: string;
};

/** The running reads each of these people holds a seat in. */
export async function seatedReads(db: Db, userIds: string[]): Promise<SeatRead[]> {
  if (userIds.length === 0) return [];
  return db
    .select({
      userId: clubMembers.userId,
      readId: clubs.id,
      slug: clubs.slug,
      title: clubs.name,
      bookId: clubs.currentBookId,
      selfPaced: clubs.selfPaced,
      status: clubMembers.status,
      joinedAt: clubMembers.joinedAt,
      notify: clubMembers.notify,
    })
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .where(and(inList(clubMembers.userId, userIds), inList(clubMembers.status, SEATED), running))
    .orderBy(asc(clubMembers.joinedAt));
}

export type WaitingRead = {
  read: typeof clubs.$inferSelect;
  role: string;
  status: string;
  seatsTaken: number;
  firstOpensAt: Date | null;
  bookSourceType: string | null;
};

/** The reads waiting on this person, an invitation to answer or a seat to pay for, with what a card of each shows. */
export async function waitingReads(db: Db, userId: string): Promise<WaitingRead[]> {
  return db
    .select({
      read: clubs,
      role: clubMembers.role,
      status: clubMembers.status,
      seatsTaken: sql<number>`(SELECT count(*) FROM club_members s WHERE s.club_id = ${clubs.id}
        AND s.status IN ('active', 'past_due'))`,
      firstOpensAt: sql<Date | null>`(SELECT min(rc.opens_at) FROM read_chapters rc
        WHERE rc.club_id = ${clubs.id})`.mapWith(readChapters.opensAt),
      bookSourceType: sql<
        string | null
      >`(SELECT b.source_type FROM books b WHERE b.id = ${clubs.currentBookId})`,
    })
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .where(and(eq(clubMembers.userId, userId), inList(clubMembers.status, WAITING), running));
}

export type SeatChapter = {
  userId: string;
  readId: string;
  chapterId: string;
  title: string;
  position: number;
  opensAt: Date | null;
  hasIntro: boolean;
  reachedAt: Date | null;
  finishedAt: Date | null;
  revealedAt: Date | null;
};

/** Every ready chapter of those reads, in order, with each of these readers' record of it on their newest trip through the book. */
export async function seatChapters(db: Db, userIds: string[]): Promise<SeatChapter[]> {
  if (userIds.length === 0) return [];
  const trip = sql`(SELECT ${readThroughs.id} FROM ${readThroughs}
    WHERE ${readThroughs.userId} = ${clubMembers.userId}
      AND ${readThroughs.bookId} = coalesce(${clubs.currentBookId}, ${bookChapters.bookId})
    ORDER BY ${readThroughs.startedAt} DESC LIMIT 1)`;
  return db
    .select({
      userId: clubMembers.userId,
      readId: readChapters.clubId,
      chapterId: readChapters.chapterId,
      title: bookChapters.title,
      position: readChapters.position,
      opensAt: readChapters.opensAt,
      hasIntro: sql<boolean>`coalesce(trim(${readChapters.intro}), '') <> ''`.mapWith(Boolean),
      reachedAt: readerChapters.reachedAt,
      finishedAt: readerChapters.finishedAt,
      revealedAt: readerChapters.revealedAt,
    })
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .innerJoin(readChapters, eq(readChapters.clubId, clubs.id))
    .innerJoin(
      bookChapters,
      and(eq(bookChapters.id, readChapters.chapterId), eq(bookChapters.status, "ready")),
    )
    .innerJoin(books, eq(books.id, bookChapters.bookId))
    .leftJoin(
      readerChapters,
      and(
        eq(readerChapters.chapterId, readChapters.chapterId),
        eq(readerChapters.userId, clubMembers.userId),
        sql`${readerChapters.readThroughId} = ${trip}`,
      ),
    )
    .where(
      and(
        inList(clubMembers.userId, userIds),
        inList(clubMembers.status, SEATED),
        running,
        sql`(${clubs.isWriter} = 0 OR (${books.freeChapters} IS NOT NULL AND ${books.withdrawnAt} IS NULL))`,
      ),
    )
    .orderBy(asc(readChapters.clubId), asc(readChapters.position));
}

export type LeaderNoteCount = { readId: string; chapterId: string; count: number; newest: Date };

/** How many notes the leader and co-leaders have shared on each open chapter of these reads. Counts only: never their text. */
export async function leaderNoteCounts(
  db: Db,
  readIds: string[],
  nowMs: number,
): Promise<LeaderNoteCount[]> {
  if (readIds.length === 0) return [];
  return db
    .select({
      readId: readChapters.clubId,
      chapterId: readChapters.chapterId,
      count: sql<number>`count(*)`,
      newest: sql<Date>`max(${annotations.createdAt})`.mapWith(annotations.createdAt),
    })
    .from(annotations)
    .innerJoin(
      readChapters,
      and(
        eq(readChapters.clubId, annotations.clubId),
        eq(readChapters.chapterId, annotations.chapterId),
      ),
    )
    .innerJoin(
      clubMembers,
      and(
        eq(clubMembers.clubId, annotations.clubId),
        eq(clubMembers.userId, annotations.userId),
        inList(clubMembers.role, LEADING),
        eq(clubMembers.status, "active"),
      ),
    )
    .where(
      and(
        inList(annotations.clubId, readIds),
        eq(annotations.visibility, "read"),
        isNull(annotations.removedAt),
        isNull(annotations.heldAt),
        lte(readChapters.opensAt, new Date(nowMs)),
      ),
    )
    .groupBy(readChapters.clubId, readChapters.chapterId);
}

export type DailyReader = {
  userId: string;
  timezone: string | null;
  prefs: NotificationPrefs | null;
};

/** Everyone with a seat in a running read, or who follows a writer with an open page: who the daily message could be for. */
export async function dailyReaders(db: Db): Promise<DailyReader[]> {
  const reader = {
    userId: profiles.id,
    timezone: profiles.timezone,
    prefs: profiles.notificationPrefs,
  };
  const seated = await db
    .selectDistinct(reader)
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .innerJoin(profiles, eq(profiles.id, clubMembers.userId))
    .where(and(inList(clubMembers.status, SEATED), running));
  const following = await db
    .selectDistinct(reader)
    .from(follows)
    .innerJoin(clubs, and(eq(clubs.creatorId, follows.followingId), openPage))
    .innerJoin(profiles, eq(profiles.id, follows.followerId));
  return [...new Map([...seated, ...following].map((r) => [r.userId, r])).values()];
}

/**
 * The chapters that became free since a time on the pages of the writers these readers follow, each with its page as the read it came
 * from. A member hears of a chapter when it opens to members, so not again here; a page for adults tells only who has confirmed.
 */
export async function followedChapters(
  db: Db,
  userIds: string[],
  sinceMs: number,
  nowMs: number,
): Promise<{ read: SeatRead; chapter: SeatChapter }[]> {
  if (userIds.length === 0) return [];
  // The same times as writer-page.ts works out for one page.
  const bodyAt = sql`(SELECT count(*) FROM book_chapters x WHERE x.book_id = ${books.id} AND x.is_body = 1
    AND x.position <= ${bookChapters.position})`;
  const freeAt = sql<
    number | null
  >`max(${readChapters.opensAt}, coalesce(${bookChapters.readyAt}, 0))
    + CASE WHEN ${bodyAt} <= ${books.freeChapters} THEN 0 ELSE ${books.freeAfterDays} * 86400000 END`;
  const rows = await db
    .select({
      userId: follows.followerId,
      readId: clubs.id,
      slug: clubs.slug,
      title: books.title,
      followedAt: follows.createdAt,
      chapterId: bookChapters.id,
      chapter: bookChapters.title,
      position: bookChapters.position,
      freeAt,
      finishedAt: sql<number | null>`(SELECT min(rc.finished_at) FROM reader_chapters rc
        WHERE rc.user_id = ${follows.followerId} AND rc.chapter_id = ${bookChapters.id})`,
    })
    .from(follows)
    .innerJoin(clubs, and(eq(clubs.creatorId, follows.followingId), openPage))
    .innerJoin(profiles, eq(profiles.id, follows.followerId))
    .innerJoin(
      books,
      and(
        eq(books.addedBy, clubs.creatorId),
        isNotNull(books.freeChapters),
        isNull(books.withdrawnAt),
      ),
    )
    .innerJoin(
      bookChapters,
      and(eq(bookChapters.bookId, books.id), eq(bookChapters.status, "ready")),
    )
    .innerJoin(
      readChapters,
      and(eq(readChapters.chapterId, bookChapters.id), eq(readChapters.clubId, clubs.id)),
    )
    .leftJoin(
      clubMembers,
      and(
        eq(clubMembers.clubId, clubs.id),
        eq(clubMembers.userId, follows.followerId),
        inList(clubMembers.status, SEATED),
      ),
    )
    .where(
      and(
        inList(follows.followerId, userIds),
        isNull(clubMembers.userId),
        or(eq(clubs.adultsOnly, false), isNotNull(profiles.adultConfirmedAt)),
        gt(freeAt, sinceMs),
        lte(freeAt, nowMs),
      ),
    )
    .orderBy(asc(books.id), asc(bookChapters.position));
  return rows.map((r) => {
    const at = { userId: r.userId, readId: r.readId };
    return {
      read: {
        ...at,
        slug: r.slug,
        title: r.title,
        bookId: null,
        selfPaced: false,
        status: "active",
        // A follower holds no seat, so there is no per-read bell to honor.
        notify: "all",
        joinedAt: r.followedAt,
      },
      chapter: {
        ...at,
        chapterId: r.chapterId,
        title: r.chapter,
        position: r.position,
        opensAt: r.freeAt === null ? null : new Date(r.freeAt),
        hasIntro: false,
        reachedAt: null,
        finishedAt: r.finishedAt === null ? null : new Date(r.finishedAt),
        revealedAt: null,
      },
    };
  });
}

/** The reads whose schedule changed for each of these readers since a time: their `read_changed` notifications. */
export async function readChangesSince(
  db: Db,
  userIds: string[],
  sinceMs: number,
): Promise<{ userId: string; readId: string; at: Date }[]> {
  if (userIds.length === 0) return [];
  const rows = await db
    .select({ userId: notifications.userId, data: notifications.data, at: notifications.createdAt })
    .from(notifications)
    .where(
      and(
        inList(notifications.userId, userIds),
        eq(notifications.type, "read_changed"),
        gt(notifications.createdAt, new Date(sinceMs)),
      ),
    );
  return rows.flatMap((r) =>
    typeof r.data?.readId === "string"
      ? [{ userId: r.userId, readId: r.data.readId, at: r.at }]
      : [],
  );
}

/** Chapters due to open within `withinMs` that are not ready yet, with the read's owner: the leader to tell. */
export async function chaptersNotReady(db: Db, nowMs: number, withinMs: number) {
  return db
    .select({
      leaderId: clubMembers.userId,
      readId: clubs.id,
      readTitle: clubs.name,
      chapterId: bookChapters.id,
      chapterTitle: bookChapters.title,
    })
    .from(readChapters)
    .innerJoin(bookChapters, eq(bookChapters.id, readChapters.chapterId))
    .innerJoin(clubs, eq(clubs.id, readChapters.clubId))
    .innerJoin(clubMembers, and(eq(clubMembers.clubId, clubs.id), eq(clubMembers.role, "owner")))
    .where(
      and(
        running,
        ne(bookChapters.status, "ready"),
        gt(readChapters.opensAt, new Date(nowMs)),
        lte(readChapters.opensAt, new Date(nowMs + withinMs)),
      ),
    );
}
