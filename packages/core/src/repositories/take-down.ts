// What taking each kind of writing down does to it, as statements for the batch that answers its report (safety.ts).
import { eq, sql } from "drizzle-orm";
import type { Db } from "../db";
import {
  annotations,
  clubPosts,
  clubs,
  clubThreads,
  diaryEntries,
  messages,
  profiles,
  readingLists,
} from "../schema";

export type Target = { targetType: string; targetId: string };

/**
 * Takes a piece down for good: held and answered with no, or reported and sent on. A review goes back to its writer's private diary;
 * a list, a profile or a read, which are more than one piece of writing, are no longer shown to the public.
 */
export function takeDownStmts(db: Db, target: Target, by: string, why: string) {
  const gone = { removedBy: by, removedAt: new Date(), removedReason: why };
  const id = target.targetId;
  switch (target.targetType) {
    case "club_post":
      return [
        db
          .update(clubPosts)
          .set({ isRemoved: true, ...gone })
          .where(eq(clubPosts.id, id)),
      ];
    case "club_thread":
      return [
        db
          .update(clubThreads)
          .set({ isRemoved: true, ...gone })
          .where(eq(clubThreads.id, id)),
      ];
    case "annotation":
      return [db.update(annotations).set(gone).where(eq(annotations.id, id))];
    case "message":
      return [db.update(messages).set(gone).where(eq(messages.id, id))];
    case "book_review":
      return [
        db
          .update(diaryEntries)
          .set({ visibility: "private", heldAt: null })
          .where(eq(diaryEntries.id, id)),
      ];
    case "reader_list":
      return [db.update(readingLists).set({ isPublic: false }).where(eq(readingLists.id, id))];
    case "read":
      return [db.update(clubs).set({ visibility: "private" }).where(eq(clubs.id, id))];
    case "profile":
      return [
        db
          .update(profiles)
          .set({
            visibility: sql`json_set(coalesce(${profiles.visibility}, '{}'), '$.profile', 'private')`,
          })
          .where(eq(profiles.id, id)),
      ];
    default:
      return [];
  }
}
