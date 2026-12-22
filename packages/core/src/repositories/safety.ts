// Blocks and reports. Every read of other people's writing takes notBlocked, so what a blocked person writes is never fetched.
import { and, desc, eq, ne, notInArray, or, type SQL, sql } from "drizzle-orm";
import { alias, type SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Db } from "../db";
import type { ReportTarget } from "../enums";
import {
  annotations,
  blocks,
  closeFriends,
  clubPosts,
  clubThreads,
  follows,
  profiles,
  reports,
} from "../schema";

/** A WHERE condition that drops rows whose author the viewer has blocked; nothing when signed out. */
export function notBlocked(db: Db, viewerId: string | null, author: SQLiteColumn): SQL | undefined {
  if (!viewerId) return undefined;
  return notInArray(
    author,
    db.select({ id: blocks.blockedId }).from(blocks).where(eq(blocks.blockerId, viewerId)),
  );
}

export async function hasBlocked(
  db: Db,
  blockerId: string | null,
  blockedId: string,
): Promise<boolean> {
  if (!blockerId) return false;
  const [row] = await db
    .select({ x: sql<number>`1` })
    .from(blocks)
    .where(and(eq(blocks.blockerId, blockerId), eq(blocks.blockedId, blockedId)))
    .limit(1);
  return !!row;
}

/** Blocks, and ends every follow and close friendship between the two, both ways. */
export async function block(db: Db, blockerId: string, blockedId: string): Promise<void> {
  const pair = (a: SQLiteColumn, b: SQLiteColumn) =>
    or(and(eq(a, blockerId), eq(b, blockedId)), and(eq(a, blockedId), eq(b, blockerId)));
  await db.batch([
    db.insert(blocks).values({ blockerId, blockedId }).onConflictDoNothing(),
    db.delete(follows).where(pair(follows.followerId, follows.followingId)),
    db.delete(closeFriends).where(pair(closeFriends.userId, closeFriends.friendId)),
  ]);
}

export async function unblock(db: Db, blockerId: string, blockedId: string): Promise<void> {
  await db
    .delete(blocks)
    .where(and(eq(blocks.blockerId, blockerId), eq(blocks.blockedId, blockedId)));
}

export async function listBlockedIds(db: Db, blockerId: string): Promise<string[]> {
  const rows = await db
    .select({ id: blocks.blockedId })
    .from(blocks)
    .where(eq(blocks.blockerId, blockerId))
    .orderBy(desc(blocks.createdAt));
  return rows.map((r) => r.id);
}

const TARGETS = {
  club_post: { table: clubPosts, id: clubPosts.id, author: clubPosts.authorId },
  club_thread: { table: clubThreads, id: clubThreads.id, author: clubThreads.authorId },
  annotation: { table: annotations, id: annotations.id, author: annotations.userId },
  profile: { table: profiles, id: profiles.id, author: profiles.id },
};

/** Who wrote a reportable thing, or null when it does not exist or is a private note. */
export async function reportedAuthor(
  db: Db,
  type: ReportTarget,
  id: string,
): Promise<string | null> {
  const target = TARGETS[type];
  const [row] = await db
    .select({ author: target.author })
    .from(target.table)
    .where(
      and(
        eq(target.id, id),
        type === "annotation" ? ne(annotations.visibility, "private") : undefined,
      ),
    )
    .limit(1);
  return row?.author ?? null;
}

// One open report per person and target: reporting the same thing twice changes nothing.
export async function createReport(db: Db, values: typeof reports.$inferInsert): Promise<void> {
  const [open] = await db
    .select({ id: reports.id })
    .from(reports)
    .where(
      and(
        eq(reports.reporterId, values.reporterId),
        eq(reports.targetType, values.targetType),
        eq(reports.targetId, values.targetId),
        eq(reports.status, "open"),
      ),
    )
    .limit(1);
  if (!open) await db.insert(reports).values(values);
}

/** Open reports, oldest first, each with what was written. */
export async function listOpenReports(db: Db, limit = 50, offset = 0) {
  const reporter = alias(profiles, "reporter");
  const reported = alias(profiles, "reported");
  const on = (type: ReportTarget, id: SQLiteColumn) =>
    and(eq(reports.targetType, type), eq(id, reports.targetId));
  return db
    .select({
      id: reports.id,
      targetType: reports.targetType,
      targetId: reports.targetId,
      reason: reports.reason,
      note: reports.note,
      createdAt: reports.createdAt,
      reporter: reporter.username,
      reportedUserId: reports.reportedUserId,
      reported: reported.username,
      content: sql<
        string | null
      >`coalesce(${clubPosts.content}, ${clubThreads.title}, ${annotations.body}, ${annotations.selectedText}, ${reported.bio})`,
    })
    .from(reports)
    .leftJoin(reporter, eq(reporter.id, reports.reporterId))
    .leftJoin(reported, eq(reported.id, reports.reportedUserId))
    .leftJoin(clubPosts, on("club_post", clubPosts.id))
    .leftJoin(clubThreads, on("club_thread", clubThreads.id))
    .leftJoin(annotations, on("annotation", annotations.id))
    .where(eq(reports.status, "open"))
    .orderBy(reports.createdAt)
    .limit(limit)
    .offset(offset);
}

/** False when no open report has that id. */
export async function closeReport(
  db: Db,
  id: string,
  status: "actioned" | "dismissed",
): Promise<boolean> {
  const rows = await db
    .update(reports)
    .set({ status, handledAt: new Date() })
    .where(and(eq(reports.id, id), eq(reports.status, "open")))
    .returning({ id: reports.id });
  return rows.length > 0;
}
