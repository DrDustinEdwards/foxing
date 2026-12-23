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
import { CHILD_SAFETY, type ReportTarget } from "../enums";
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
  messages,
  profiles,
  readingLists,
  reports,
} from "../schema";
import { dropCopy, sendCopy, sendReport } from "./report-copies";

/** A WHERE condition that drops rows whose author the viewer has blocked; nothing when signed out. */
export function notBlocked(db: Db, viewerId: string | null, author: SQLiteColumn): SQL | undefined {
  if (!viewerId) return undefined;
  return notInArray(
    author,
    db.select({ id: blocks.blockedId }).from(blocks).where(eq(blocks.blockerId, viewerId)),
  );
}

/** A WHERE condition that drops what the screen holds for a person to look at, except from its own writer. */
export function notHeld(
  heldAt: SQLiteColumn,
  author: SQLiteColumn,
  viewerId: string | null,
): SQL | undefined {
  return viewerId ? or(isNull(heldAt), eq(author, viewerId)) : isNull(heldAt);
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
    // A post in a held thread is held with it: nobody but its writer has seen it, so nobody reports it.
    shared: and(
      eq(clubPosts.isRemoved, false),
      isNull(clubPosts.heldAt),
      sql`NOT EXISTS (SELECT 1 FROM club_threads WHERE id = ${clubPosts.threadId} AND held_at IS NOT NULL)`,
    ),
    read: sql<string | null>`(SELECT club_id FROM club_threads WHERE id = ${clubPosts.threadId})`,
    text: clubPosts.content,
  },
  club_thread: {
    table: clubThreads,
    id: clubThreads.id,
    author: clubThreads.authorId,
    shared: and(eq(clubThreads.isRemoved, false), isNull(clubThreads.heldAt)),
    read: clubThreads.clubId,
    text: clubThreads.title,
  },
  annotation: {
    table: annotations,
    id: annotations.id,
    author: annotations.userId,
    shared: and(
      ne(annotations.visibility, "private"),
      isNull(annotations.removedAt),
      isNull(annotations.heldAt),
    ),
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
    shared: and(
      ne(diaryEntries.visibility, "private"),
      isNotNull(diaryEntries.review),
      isNull(diaryEntries.heldAt),
    ),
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
  // A one-to-one message, reported by the reader it was sent to (domain/messages.ts says who that is).
  message: {
    table: messages,
    id: messages.id,
    author: messages.senderId,
    shared: and(isNull(messages.removedAt), isNull(messages.heldAt)),
    read: nothing,
    text: messages.body,
  },
};

const HELD_BACK = "Held before anyone saw it, and not let through.";

/** The screen's own report names the writer as its reporter (domain/screen.ts). */
const heldByScreen = sql<number>`${reports.reporterId} = ${reports.reportedUserId}`;

/** The open reports on one thing. */
const on = (target: { targetType: string; targetId: string }) =>
  and(
    eq(reports.targetType, target.targetType),
    eq(reports.targetId, target.targetId),
    eq(reports.status, "open"),
  );

const HELD = {
  club_post: [clubPosts, clubPosts.id],
  club_thread: [clubThreads, clubThreads.id],
  annotation: [annotations, annotations.id],
  book_review: [diaryEntries, diaryEntries.id],
  message: [messages, messages.id],
} as const;

export type Screened = keyof typeof HELD;

/** A held piece its writer deleted, or a leader took down, leaves nothing for a person to look at. */
export async function forgetHeld(
  db: Db,
  type: Screened,
  piece: { id: string; heldAt: Date | null },
) {
  if (piece.heldAt) await closeReportsOn(db, { targetType: type, targetId: piece.id }, "dismissed");
}

/**
 * The screen's own open report on a held piece is the one its writer made; it shows the piece as it now reads. Where a child may be
 * at risk what it said before stays under it, so an edit cannot remove what was held.
 */
export async function retextHeld(db: Db, type: Screened, id: string, by: string, text: string) {
  await db
    .update(reports)
    .set({
      reportedText: sql`CASE WHEN ${reports.reason} = ${CHILD_SAFETY}
        THEN substr(${text} || char(10, 10) || 'Before an edit: ' || coalesce(${reports.reportedText}, ''), 1, 200000)
        ELSE ${text} END`,
    })
    .where(
      and(
        eq(reports.targetType, type),
        eq(reports.targetId, id),
        eq(reports.reporterId, by),
        eq(reports.status, "open"),
      ),
    );
}

/**
 * Lets a held piece through to everyone who could have seen it. Nothing happens for a kind the screen does not hold, or while the
 * screen's own child safety report on it is open: only an admin answers that.
 */
export async function release(db: Db, target: { targetType: string; targetId: string }) {
  if (!(target.targetType in HELD)) return;
  const [table, id] = HELD[target.targetType as Screened];
  await db
    .update(table)
    .set({ heldAt: null })
    .where(
      and(
        eq(id, target.targetId),
        sql`NOT EXISTS (SELECT 1 FROM reports WHERE ${and(on(target), eq(reports.reason, CHILD_SAFETY), heldByScreen)})`,
      ),
    );
}

/** A person answers a held piece with no: it comes down for good. A held review goes back to its writer's private diary. */
export async function takeDownHeld(
  db: Db,
  target: { targetType: string; targetId: string },
  by: string,
  why = HELD_BACK,
) {
  const gone = { removedBy: by, removedAt: new Date(), removedReason: why };
  const id = target.targetId;
  if (target.targetType === "club_post")
    await db
      .update(clubPosts)
      .set({ isRemoved: true, ...gone })
      .where(eq(clubPosts.id, id));
  else if (target.targetType === "club_thread")
    await db
      .update(clubThreads)
      .set({ isRemoved: true, ...gone })
      .where(eq(clubThreads.id, id));
  else if (target.targetType === "annotation")
    await db.update(annotations).set(gone).where(eq(annotations.id, id));
  else if (target.targetType === "message")
    await db.update(messages).set(gone).where(eq(messages.id, id));
  else if (target.targetType === "book_review")
    await db
      .update(diaryEntries)
      .set({ visibility: "private", heldAt: null })
      .where(eq(diaryEntries.id, id));
}

/** A reportable thing: who wrote it, the read it was written in and what it says. Null when it does not exist or is private. */
export async function reported(db: Db, type: keyof typeof TARGETS, id: string) {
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

// One open report per person and target, and one more when a child is at risk, decided inside the insert so two requests at once cannot both add one.
export async function createReport(db: Db, values: typeof reports.$inferInsert): Promise<void> {
  const v = { id: nanoid(), createdAt: new Date(), ...values };
  await db.run(sql`INSERT INTO reports
      (id, reporter_id, target_type, target_id, reported_user_id, reason, note, status, created_at, club_id, reported_text, reported_image)
    SELECT ${v.id}, ${v.reporterId}, ${v.targetType}, ${v.targetId}, ${v.reportedUserId ?? null}, ${v.reason},
      ${v.note ?? null}, 'open', ${v.createdAt.getTime()}, ${v.clubId ?? null}, ${v.reportedText ?? null},
      CASE WHEN ${v.targetType} = 'club_post' THEN (SELECT image_key FROM club_posts WHERE id = ${v.targetId}) END
    WHERE NOT EXISTS (SELECT 1 FROM reports WHERE reporter_id = ${v.reporterId}
      AND target_type = ${v.targetType} AND target_id = ${v.targetId} AND status = 'open'
      AND (reason = ${CHILD_SAFETY}) = (${v.reason} = ${CHILD_SAFETY}))`);
}

/** The stored picture a report or a child safety record names (a record has its report's id). */
export async function reportPhotoKey(db: Db, id: string): Promise<string | null> {
  const [row] = await db.all<{ key: string | null }>(sql`
    SELECT reported_image AS key FROM reports WHERE id = ${id} AND reported_image IS NOT NULL
    UNION ALL SELECT record ->> 'image' FROM report_copies WHERE id = ${id} LIMIT 1`);
  return row?.key ?? null;
}

/** Open reports, a child at risk first and then the oldest, each with what was written; a child safety report reads as it was made. */
export async function listOpenReports(db: Db, limit = 50, offset = 0) {
  const reporter = alias(profiles, "reporter");
  const reported = alias(profiles, "reported");
  const isOn = (type: ReportTarget, id: SQLiteColumn) =>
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
      held: heldByScreen,
      hasPhoto: sql<number>`${reports.reportedImage} IS NOT NULL`.mapWith(Boolean),
      reportedUserId: reports.reportedUserId,
      reported: reported.username,
      content: sql<
        string | null
      >`coalesce(CASE WHEN ${reports.reason} = ${CHILD_SAFETY} THEN ${reports.reportedText} END, ${clubPosts.content}, ${clubThreads.title}, ${annotations.body}, ${annotations.selectedText}, ${diaryEntries.review}, ${listText}, ${reports.reportedText}, ${reported.bio})`,
    })
    .from(reports)
    .leftJoin(reporter, eq(reporter.id, reports.reporterId))
    .leftJoin(reported, eq(reported.id, reports.reportedUserId))
    .leftJoin(clubPosts, isOn("club_post", clubPosts.id))
    .leftJoin(clubThreads, isOn("club_thread", clubThreads.id))
    .leftJoin(annotations, isOn("annotation", annotations.id))
    .leftJoin(diaryEntries, isOn("book_review", diaryEntries.id))
    .leftJoin(readingLists, isOn("reader_list", readingLists.id))
    .where(eq(reports.status, "open"))
    .orderBy(desc(eq(reports.reason, CHILD_SAFETY)), reports.createdAt)
    .limit(limit)
    .offset(offset);
}

/**
 * The open reports a read's leaders handle: about what was written in the read, by someone who is not leading it. A report on
 * the read itself, on what its leader or a co-leader wrote, or that a child is at risk, is the admin's alone.
 */
export function forLeadersOf(readId: string): SQL | undefined {
  return and(
    eq(reports.clubId, readId),
    eq(reports.status, "open"),
    ne(reports.targetType, "read"),
    ne(reports.reason, CHILD_SAFETY),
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
      held: heldByScreen,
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

/** Closes the open reports on one thing: once it is taken down, or let stand, each is answered. One that a child is at risk stays open for an admin, who answers it by its own id. */
export async function closeReportsOn(
  db: Db,
  target: { targetType: string; targetId: string },
  status: "actioned" | "dismissed",
): Promise<void> {
  await db
    .update(reports)
    .set({ status, handledAt: new Date() })
    .where(and(on(target), ne(reports.reason, CHILD_SAFETY)));
}

/**
 * The admin answers a report. Answering the screen's own report decides the held piece as
 * well: dismissed lets it through, actioned takes it down, and either answers every report of it. A report whose account is gone
 * waits as a copy (report-copies.ts), and is let go. Null when no open report had that id; `released` names a held piece this
 * answer let through.
 */
export async function closeReport(
  db: Db,
  id: string,
  status: "actioned" | "dismissed",
  by: string,
): Promise<{ released: { targetType: string; targetId: string } | null } | null> {
  const [row] = await db
    .update(reports)
    .set({ status, handledAt: new Date() })
    .where(and(eq(reports.id, id), eq(reports.status, "open")))
    .returning({
      targetType: reports.targetType,
      targetId: reports.targetId,
      held: heldByScreen,
    });
  if (row?.held) {
    if (status === "dismissed") await release(db, row);
    else await takeDownHeld(db, row, by);
    await closeReportsOn(db, row, status);
  } else if (row?.targetType === "message" && status === "actioned") {
    // A reported message has no leader to take it down: the admin's yes does, for both readers.
    await takeDownHeld(db, row, by, "Reported, and removed by Foxing.");
    await closeReportsOn(db, row, status);
  }
  if (row) return { released: row.held && status === "dismissed" ? row : null };
  return (await dropCopy(db, id)) ? { released: null } : null;
}

/** The admin sent a report to NCMEC: what it was about is kept for a year and comes down. False when nothing open has that id. */
export async function sentReport(db: Db, id: string, reference: string, by: string) {
  const row = await sendReport(db, id, reference);
  if (!row) return sendCopy(db, id, reference);
  await takeDownHeld(db, row, by, "Removed by Foxing.");
  return true;
}
