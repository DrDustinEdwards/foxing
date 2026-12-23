// What Today and the daily message are worked out from: each seat's read, its chapters with the reader's record of them on their
// current trip through the book, and what the leaders have added. Read only.
import { inList } from "@dustinedwards/site-runtime/d1";
import { and, asc, eq, gt, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import type { Db } from "../db";
import type { NotificationPrefs } from "../domain/push";
import {
  annotations,
  bookChapters,
  clubMembers,
  clubs,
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
    WHERE ${readThroughs.userId} = ${clubMembers.userId} AND ${readThroughs.bookId} = ${clubs.currentBookId}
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
    .leftJoin(
      readerChapters,
      and(
        eq(readerChapters.chapterId, readChapters.chapterId),
        eq(readerChapters.userId, clubMembers.userId),
        sql`${readerChapters.readThroughId} = ${trip}`,
      ),
    )
    .where(and(inList(clubMembers.userId, userIds), inList(clubMembers.status, SEATED), running))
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

/** Everyone with a seat in a running read: who the daily message could be for. */
export async function dailyReaders(db: Db): Promise<DailyReader[]> {
  return db
    .selectDistinct({
      userId: profiles.id,
      timezone: profiles.timezone,
      prefs: profiles.notificationPrefs,
    })
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .innerJoin(profiles, eq(profiles.id, clubMembers.userId))
    .where(and(inList(clubMembers.status, SEATED), running));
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
