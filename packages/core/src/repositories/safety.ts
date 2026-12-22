// Blocks and reports. Every read of other people's writing takes notBlocked, so what a blocked person writes is never fetched.
import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  ne,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias, type SQLiteColumn } from "drizzle-orm/sqlite-core";
import { nanoid } from "nanoid";
import type { Db } from "../db";
import type { ReportTarget } from "../enums";
import {
  annotations,
  blocks,
  closeFriends,
  clubMembers,
  clubPosts,
  clubThreads,
  clubs,
  diaryEntries,
  follows,
  profiles,
  readingLists,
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

/** Whether a block stands, either way, between two people. */
export async function blockedPair(db: Db, a: string, b: string): Promise<boolean> {
  return (await hasBlocked(db, a, b)) || hasBlocked(db, b, a);
}

/** Whether a block stands, either way, between this person and any of the people who lead a read or a club. */
export async function blockedWithLeaders(db: Db, userId: string, readId: string): Promise<boolean> {
  const [row] = await db
    .select({ x: sql<number>`1` })
    .from(blocks)
    .innerJoin(
      clubMembers,
      and(
        eq(clubMembers.clubId, readId),
        eq(clubMembers.status, "active"),
        inArray(clubMembers.role, ["owner", "moderator"]),
        or(
          and(eq(blocks.blockerId, userId), eq(blocks.blockedId, clubMembers.userId)),
          and(eq(blocks.blockedId, userId), eq(blocks.blockerId, clubMembers.userId)),
        ),
      ),
    )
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

const nothing = sql<string | null>`NULL`;
const listText = sql<string>`${readingLists.title} || coalesce(char(10) || ${readingLists.description}, '')`;

// `shared` is what makes a thing reportable when it can also be private. `read` is the read it was written in, whose leaders get
// the report; `text` is what it says, kept with the report so the report still reads after the thing is edited or gone.
const TARGETS = {
  club_post: {
    table: clubPosts,
    id: clubPosts.id,
    author: clubPosts.authorId,
    shared: eq(clubPosts.isRemoved, false),
    read: sql<string | null>`(SELECT club_id FROM club_threads WHERE id = ${clubPosts.threadId})`,
    text: clubPosts.content,
  },
  club_thread: {
    table: clubThreads,
    id: clubThreads.id,
    author: clubThreads.authorId,
    shared: eq(clubThreads.isRemoved, false),
    read: clubThreads.clubId,
    text: clubThreads.title,
  },
  annotation: {
    table: annotations,
    id: annotations.id,
    author: annotations.userId,
    shared: and(ne(annotations.visibility, "private"), isNull(annotations.removedAt)),
    read: annotations.clubId,
    text: sql<string | null>`coalesce(${annotations.body}, ${annotations.selectedText})`,
  },
  profile: {
    table: profiles,
    id: profiles.id,
    author: profiles.id,
    read: nothing,
    text: profiles.bio,
  },
  book_review: {
    table: diaryEntries,
    id: diaryEntries.id,
    author: diaryEntries.userId,
    shared: and(ne(diaryEntries.visibility, "private"), isNotNull(diaryEntries.review)),
    read: nothing,
    text: diaryEntries.review,
  },
  reader_list: {
    table: readingLists,
    id: readingLists.id,
    author: readingLists.userId,
    shared: eq(readingLists.isPublic, true),
    read: nothing,
    text: listText,
  },
  // The read's own page: its title and About, which its leader wrote.
  read: {
    table: clubs,
    id: clubs.id,
    author: clubs.creatorId,
    shared: isNotNull(clubs.publishedAt),
    read: clubs.id,
    listed: sql<number>`${clubs.visibility} = 'public'`,
    text: sql<string>`${clubs.name} || coalesce(char(10) || ${clubs.description}, '')`,
  },
};

/** A reportable thing: who wrote it, the read it was written in and what it says. Null when it does not exist or is private. */
export async function reported(db: Db, type: Exclude<ReportTarget, "ai_answer">, id: string) {
  const target = TARGETS[type];
  const [row] = await db
    .select({
      author: target.author,
      read: target.read,
      text: target.text,
      /** A read anyone can find; only the `read` target says so. */
      listed: "listed" in target ? target.listed : sql<number>`0`,
    })
    .from(target.table)
    .where(and(eq(target.id, id), "shared" in target ? target.shared : undefined))
    .limit(1);
  return row ?? null;
}

// One open report per person and target, decided inside the insert so two requests at once cannot both add one.
export async function createReport(db: Db, values: typeof reports.$inferInsert): Promise<void> {
  const v = { id: nanoid(), createdAt: new Date(), ...values };
  await db.run(sql`INSERT INTO reports
      (id, reporter_id, target_type, target_id, reported_user_id, reason, note, status, created_at, club_id, reported_text)
    SELECT ${v.id}, ${v.reporterId}, ${v.targetType}, ${v.targetId}, ${v.reportedUserId ?? null}, ${v.reason},
      ${v.note ?? null}, 'open', ${v.createdAt.getTime()}, ${v.clubId ?? null}, ${v.reportedText ?? null}
    WHERE NOT EXISTS (SELECT 1 FROM reports WHERE reporter_id = ${v.reporterId}
      AND target_type = ${v.targetType} AND target_id = ${v.targetId} AND status = 'open')`);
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
      >`coalesce(${clubPosts.content}, ${clubThreads.title}, ${annotations.body}, ${annotations.selectedText}, ${diaryEntries.review}, ${listText}, ${reports.reportedText}, ${reported.bio})`,
    })
    .from(reports)
    .leftJoin(reporter, eq(reporter.id, reports.reporterId))
    .leftJoin(reported, eq(reported.id, reports.reportedUserId))
    .leftJoin(clubPosts, on("club_post", clubPosts.id))
    .leftJoin(clubThreads, on("club_thread", clubThreads.id))
    .leftJoin(annotations, on("annotation", annotations.id))
    .leftJoin(diaryEntries, on("book_review", diaryEntries.id))
    .leftJoin(readingLists, on("reader_list", readingLists.id))
    .where(eq(reports.status, "open"))
    .orderBy(reports.createdAt)
    .limit(limit)
    .offset(offset);
}

/**
 * The open reports a read's leaders handle: about what was written in the read, by someone who is not leading it. A report on
 * the read itself, or on what its leader or a co-leader wrote, is the admin's alone.
 */
export function forLeadersOf(readId: string): SQL | undefined {
  return and(
    eq(reports.clubId, readId),
    eq(reports.status, "open"),
    ne(reports.targetType, "read"),
    sql`${reports.reportedUserId} NOT IN (SELECT user_id FROM club_members
      WHERE club_id = ${readId} AND role IN ('owner', 'moderator') AND status IN ('active', 'past_due'))`,
  );
}

/** A page of 50 of the leaders' queue, oldest first, and whether more follow. Who reported, and their note, are not read. */
export async function listReadReports(db: Db, readId: string, after?: { at: number; id: string }) {
  const rows = await db
    .select({
      id: reports.id,
      targetType: reports.targetType,
      targetId: reports.targetId,
      reason: reports.reason,
      reportedText: reports.reportedText,
      reportedUserId: reports.reportedUserId,
      createdAt: reports.createdAt,
    })
    .from(reports)
    .where(
      and(
        forLeadersOf(readId),
        after
          ? or(
              gt(reports.createdAt, new Date(after.at)),
              and(eq(reports.createdAt, new Date(after.at)), gt(reports.id, after.id)),
            )
          : undefined,
      ),
    )
    .orderBy(reports.createdAt, reports.id)
    .limit(51);
  return { rows: rows.slice(0, 50), more: rows.length > 50 };
}

/** One report of the leaders' queue, or null. */
export async function getReadReport(db: Db, readId: string, id: string) {
  const [row] = await db
    .select({ id: reports.id, targetType: reports.targetType, targetId: reports.targetId })
    .from(reports)
    .where(and(forLeadersOf(readId), eq(reports.id, id)))
    .limit(1);
  return row ?? null;
}

/** Closes every open report on one thing: once it is taken down, or let stand, each report of it is answered. */
export async function closeReportsOn(
  db: Db,
  target: { targetType: string; targetId: string },
  status: "actioned" | "dismissed",
): Promise<void> {
  await db
    .update(reports)
    .set({ status, handledAt: new Date() })
    .where(
      and(
        eq(reports.targetType, target.targetType),
        eq(reports.targetId, target.targetId),
        eq(reports.status, "open"),
      ),
    );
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
