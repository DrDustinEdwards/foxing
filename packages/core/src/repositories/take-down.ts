// What taking each kind of writing down, or letting a held piece through, does to it: statements for the batch that answers its
// report (safety.ts).
import { and, eq, isNull, ne, sql, type SQL } from "drizzle-orm";
import { CHILD_SAFETY } from "../enums";
import type { Db } from "../db";
import {
  activityEvents,
  annotations,
  clubPosts,
  clubs,
  clubThreads,
  diaryEntries,
  messages,
  profiles,
  readingLists,
  reports,
} from "../schema";

export type Target = { targetType: string; targetId: string };

/** The screen's own report names the writer as its reporter (domain/screen.ts). */
export const heldByScreen = sql<number>`${reports.reporterId} = ${reports.reportedUserId}`;

/** The open reports on one thing. */
export const on = (target: Target) =>
  and(
    eq(reports.targetType, target.targetType),
    eq(reports.targetId, target.targetId),
    eq(reports.status, "open"),
  );

/** True while nobody has answered this report: it holds an answer's other statements to the admin whose answer lands first. */
export const stillOpen = (id: string) =>
  sql`EXISTS (SELECT 1 FROM reports AS asked WHERE asked.id = ${id} AND asked.status = 'open')`;

const HELD = {
  club_post: [clubPosts, clubPosts.id],
  club_thread: [clubThreads, clubThreads.id],
  annotation: [annotations, annotations.id],
  book_review: [diaryEntries, diaryEntries.id],
  message: [messages, messages.id],
} as const;

export type Screened = keyof typeof HELD;

/** `answering` is the report whose answer lets the piece through: still open while this runs, and not what keeps the piece held. */
export function releaseStmts(db: Db, target: Target, answering?: string) {
  if (!(target.targetType in HELD)) return [];
  const [table, id] = HELD[target.targetType as Screened];
  return [
    db
      .update(table)
      .set({ heldAt: null })
      .where(
        and(
          eq(id, target.targetId),
          answering ? stillOpen(answering) : undefined,
          sql`NOT EXISTS (SELECT 1 FROM reports WHERE ${and(on(target), eq(reports.reason, CHILD_SAFETY), heldByScreen, answering ? ne(reports.id, answering) : undefined)})`,
        ),
      ),
    // A review's feed line went private with it (domain/diary.ts updateEntry). One still held changes nothing.
    ...(target.targetType === "book_review"
      ? [
          db
            .update(activityEvents)
            .set({ visibility: diaryEntries.visibility })
            .from(diaryEntries)
            .where(
              and(
                eq(diaryEntries.id, target.targetId),
                isNull(diaryEntries.heldAt),
                eq(activityEvents.userId, diaryEntries.userId),
                eq(activityEvents.targetId, diaryEntries.id),
              ),
            ),
        ]
      : []),
  ];
}

/**
 * Takes a piece down for good: held and answered with no, or reported and sent on. A review goes back to its writer's private diary;
 * a list, a profile or a read, which are more than one piece of writing, are no longer shown to the public. `only` holds every
 * statement to the answer that won, where two admins answer one report at once.
 */
export function takeDownStmts(db: Db, target: Target, by: string, why: string, only?: SQL) {
  const gone = { removedBy: by, removedAt: new Date(), removedReason: why };
  const id = target.targetId;
  switch (target.targetType) {
    case "club_post":
      return [
        db
          .update(clubPosts)
          .set({ isRemoved: true, ...gone })
          .where(and(eq(clubPosts.id, id), only)),
      ];
    case "club_thread":
      return [
        db
          .update(clubThreads)
          .set({ isRemoved: true, ...gone })
          .where(and(eq(clubThreads.id, id), only)),
      ];
    case "annotation":
      return [
        db
          .update(annotations)
          .set(gone)
          .where(and(eq(annotations.id, id), only)),
      ];
    case "message":
      return [
        db
          .update(messages)
          .set(gone)
          .where(and(eq(messages.id, id), only)),
      ];
    case "book_review":
      return [
        db
          .update(diaryEntries)
          .set({ visibility: "private", heldAt: null })
          .where(and(eq(diaryEntries.id, id), only)),
      ];
    case "reader_list":
      return [
        db
          .update(readingLists)
          .set({ isPublic: false })
          .where(and(eq(readingLists.id, id), only)),
      ];
    case "read":
      return [
        db
          .update(clubs)
          .set({ visibility: "private" })
          .where(and(eq(clubs.id, id), only)),
      ];
    case "profile":
      return [
        db
          .update(profiles)
          .set({
            visibility: sql`json_set(coalesce(${profiles.visibility}, '{}'), '$.profile', 'private')`,
          })
          .where(and(eq(profiles.id, id), only)),
      ];
    default:
      return [];
  }
}
