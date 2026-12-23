// Account export and erasure from ONE registry of user-scoped tables, so they cannot drift. The completeness test
// (packages/core/test/account-export.test.ts) fails if a table with a foreign key to `user` is neither here nor excluded.
// Deletion is child-first; D1's ON DELETE CASCADE from user is only a backstop, so erasure does not depend on foreign-key enforcement.
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import type { AccountRead, SeatRole } from "@foxing/types";
import { and, eq, getTableName, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { SeatBilling } from "./club-guards";
import { domainErrors } from "./errors";
import { rankSuccessors } from "./membership";
import { cancelRead, canTakeOver, handOverStatements, readState } from "./reads";
import { releasesForExport } from "./release-books";
import { importsOf } from "./shelf-import";
import { uploadsOf } from "./uploads";
import type { Db } from "../db";
import { chapterSpans } from "../repositories/reads";
import {
  account,
  activityEvents,
  announcements,
  authEvents,
  annotations,
  blocks,
  bookRights,
  books,
  closeFriends,
  clubMeetingRsvps,
  clubMeetings,
  clubMembers,
  clubPollVotes,
  clubPolls,
  clubPosts,
  conversations,
  messages,
  clubThreads,
  clubs,
  companionMessages,
  companionThreads,
  companionUsage,
  customShelfBooks,
  customShelves,
  diaryEntries,
  follows,
  journalPostVersions,
  journalPosts,
  leaderAccounts,
  orderPayments,
  notifications,
  orders,
  passkey,
  profiles,
  pushTokens,
  reactions,
  readerChapters,
  readingGoals,
  readingListBooks,
  readingLists,
  readingSessions,
  readingStreaks,
  session,
  user,
  readThroughs,
  reports,
  userBooks,
  verification,
  vocabulary,
  writerRecommendations,
} from "../schema";
import { CANCELED } from "../repositories/orders";
import { keepBeforeErasure } from "../repositories/report-copies";

type Entry = {
  key: string;
  tableName: string;
  select: (db: Db, userId: string) => Promise<unknown[]>;
  del: (db: Db, userId: string) => BatchItem<"sqlite">;
};

function byColumn(key: string, table: SQLiteTable, column: SQLiteColumn): Entry {
  return {
    key,
    tableName: getTableName(table),
    select: (db, userId) => db.select().from(table).where(eq(column, userId)),
    del: (db, userId) => db.delete(table).where(eq(column, userId)),
  };
}

function byEitherColumn(key: string, table: SQLiteTable, a: SQLiteColumn, b: SQLiteColumn): Entry {
  return {
    key,
    tableName: getTableName(table),
    select: (db, userId) =>
      db
        .select()
        .from(table)
        .where(or(eq(a, userId), eq(b, userId))),
    del: (db, userId) => db.delete(table).where(or(eq(a, userId), eq(b, userId))),
  };
}

/** Grandchildren with no user column: matched through the parent the user owns. */
function byParent(
  key: string,
  table: SQLiteTable,
  fk: SQLiteColumn,
  parentTable: SQLiteTable,
  parentPk: SQLiteColumn,
  parentUser: SQLiteColumn,
): Entry {
  const parent = (db: Db, userId: string) =>
    db.select({ id: parentPk }).from(parentTable).where(eq(parentUser, userId));
  return {
    key,
    tableName: getTableName(table),
    select: (db, userId) =>
      db
        .select()
        .from(table)
        .where(inArray(fk, parent(db, userId))),
    del: (db, userId) => db.delete(table).where(inArray(fk, parent(db, userId))),
  };
}

const REGISTRY: Entry[] = [
  byParent(
    "customShelfBooks",
    customShelfBooks,
    customShelfBooks.shelfId,
    customShelves,
    customShelves.id,
    customShelves.userId,
  ),
  byParent(
    "readingListBooks",
    readingListBooks,
    readingListBooks.listId,
    readingLists,
    readingLists.id,
    readingLists.userId,
  ),
  byParent(
    "companionMessages",
    companionMessages,
    companionMessages.threadId,
    companionThreads,
    companionThreads.id,
    companionThreads.userId,
  ),
  byColumn("clubPollVotes", clubPollVotes, clubPollVotes.userId),
  byColumn("clubMeetingRsvps", clubMeetingRsvps, clubMeetingRsvps.userId),
  // Who they talked with and when. Whether the other reader declined or has read it is not told, here as in the app.
  {
    ...byEitherColumn("conversations", conversations, conversations.userA, conversations.userB),
    select: (db, userId) =>
      db
        .select({
          id: conversations.id,
          userA: conversations.userA,
          userB: conversations.userB,
          requestedBy: conversations.requestedBy,
          acceptedAt: conversations.acceptedAt,
          lastMessageAt: conversations.lastMessageAt,
          createdAt: conversations.createdAt,
        })
        .from(conversations)
        .where(or(eq(conversations.userA, userId), eq(conversations.userB, userId))),
  },
  // What the reader sent. What was sent to them is the other reader's.
  byColumn("messages", messages, messages.senderId),
  byColumn("clubPosts", clubPosts, clubPosts.authorId),
  byColumn("clubThreads", clubThreads, clubThreads.authorId),
  byColumn("clubPolls", clubPolls, clubPolls.createdBy),
  byColumn("clubMeetings", clubMeetings, clubMeetings.createdBy),
  byColumn("clubMembers", clubMembers, clubMembers.userId),
  byColumn("clubs", clubs, clubs.creatorId),
  byColumn("userBooks", userBooks, userBooks.userId),
  byColumn("readerChapters", readerChapters, readerChapters.userId),
  byColumn("readThroughs", readThroughs, readThroughs.userId),
  byColumn("diaryEntries", diaryEntries, diaryEntries.userId),
  byColumn("readingSessions", readingSessions, readingSessions.userId),
  byColumn("readingGoals", readingGoals, readingGoals.userId),
  byColumn("readingStreaks", readingStreaks, readingStreaks.userId),
  byColumn("vocabulary", vocabulary, vocabulary.userId),
  byColumn("customShelves", customShelves, customShelves.userId),
  byColumn("annotations", annotations, annotations.userId),
  byColumn("reactions", reactions, reactions.userId),
  byEitherColumn("follows", follows, follows.followerId, follows.followingId),
  byColumn("closeFriends", closeFriends, closeFriends.userId),
  byColumn("writerRecommendations", writerRecommendations, writerRecommendations.writerId),
  // Only the reader's own: who blocked or reported them is not theirs to see.
  byColumn("blocks", blocks, blocks.blockerId),
  // A held piece's report names its writer as its reporter: not theirs either.
  {
    ...byColumn("reports", reports, reports.reporterId),
    select: (db, userId) =>
      db
        .select()
        .from(reports)
        .where(
          and(
            eq(reports.reporterId, userId),
            or(isNull(reports.reportedUserId), ne(reports.reportedUserId, userId)),
          ),
        ),
  },
  byColumn("readingLists", readingLists, readingLists.userId),
  byColumn("activityEvents", activityEvents, activityEvents.userId),
  byColumn("notifications", notifications, notifications.userId),
  byColumn("pushTokens", pushTokens, pushTokens.userId),
  byColumn("companionThreads", companionThreads, companionThreads.userId),
  byColumn("companionUsage", companionUsage, companionUsage.userId),
  byColumn("leaderAccounts", leaderAccounts, leaderAccounts.userId),
  // Financial records: exported, and kept without the person on deletion.
  {
    ...byColumn("orders", orders, orders.userId),
    del: (db, userId) => db.update(orders).set({ userId: null }).where(eq(orders.userId, userId)),
  },
  byColumn("profiles", profiles, profiles.id),
];

/** `releases` is not one table: a person's own books, each with its rights and chapter list. */
export const ACCOUNT_EXPORT_KEYS: string[] = [...REGISTRY.map((e) => e.key), "releases"];

export const USER_SCOPED_TABLE_NAMES: ReadonlySet<string> = new Set(
  REGISTRY.map((e) => e.tableName),
);

/** Tables with a foreign key to `user` left out on purpose: Better Auth's own rows (its deleteUser removes them), public content whose FK is ON DELETE SET NULL, so attribution is nulled and the content stays, and the payments of other people's orders, which name the read's leader and stay without them (a leader's own money is in their leader account and at Stripe). */
export const ACCOUNT_EXPORT_EXCLUDED: ReadonlySet<string> = new Set([
  getTableName(user),
  getTableName(session),
  getTableName(account),
  getTableName(verification),
  getTableName(passkey),
  getTableName(books),
  getTableName(bookRights),
  getTableName(journalPosts),
  getTableName(journalPostVersions),
  getTableName(announcements),
  getTableName(orderPayments),
]);

export async function exportAccount(db: Db, userId: string): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const entry of REGISTRY) {
    out[entry.key] = await entry.select(db, userId);
  }
  out.releases = await releasesForExport(db, userId);
  return out;
}

/**
 * GET /account/reads: what deleting the account does to each read the person leads, so one person leaving never deletes everyone
 * else's talk. A read goes to someone who may take it over (domain/reads.ts canTakeOver), or is canceled with refunds and goes with
 * the account. `refundCents` is what canceling it would give back to its readers.
 */
export async function accountReads(
  db: Db,
  userId: string,
  billing: SeatBilling,
): Promise<AccountRead[]> {
  // A book's forum belongs to Foxing's own account in name only: nobody leads it, and it is never handed on or canceled.
  const led = await db
    .select()
    .from(clubs)
    .where(and(eq(clubs.creatorId, userId), eq(clubs.isForum, false)));
  const spans = await chapterSpans(
    db,
    led.map((r) => r.id),
  );
  const out: AccountRead[] = [];
  for (const read of led) {
    const seats = await db
      .select({ seat: clubMembers, username: profiles.username, displayName: profiles.displayName })
      .from(clubMembers)
      .leftJoin(profiles, eq(profiles.id, clubMembers.userId))
      .where(eq(clubMembers.clubId, read.id));
    const ranked = rankSuccessors(
      seats.map((s) => ({ ...s.seat, name: s.displayName || s.username || "A reader" })),
      userId,
    );
    const candidates: AccountRead["candidates"] = [];
    let ownRelease = false;
    // A draft has nobody in it who knows it: it goes with the account.
    for (const seat of read.publishedAt ? ranked : []) {
      const answer = await canTakeOver(db, read, seat, billing);
      ownRelease ||= answer === "own_release";
      if (answer === "ok") {
        candidates.push({ userId: seat.userId, name: seat.name, role: seat.role as SeatRole });
      }
    }
    const state = readState(read, spans.get(read.id), Date.now());
    out.push({
      read: { id: read.id, slug: read.slug, title: read.name },
      state,
      isPaid: !!read.priceCents,
      outcome:
        candidates.length > 0
          ? "hand_over"
          : ownRelease && state === "finished"
            ? "keep"
            : "cancel",
      candidates,
      suggested: candidates[0]?.userId ?? null,
      refundCents: await billing.refundOnCancel(read.id),
    });
  }
  return out;
}

/** The leader's choice per read: who takes it over, or null to cancel it. A read left out goes to its suggested successor. */
export type ClubSuccessors = Record<string, string | null>;

/** The hand-overs a deletion makes, and the reads it cancels instead. A pick nobody may make is refused before anything is deleted. */
async function handoverPlan(db: Db, userId: string, chosen: ClubSuccessors, billing: SeatBilling) {
  const plan = await accountReads(db, userId, billing);
  const led = new Set(plan.map((r) => r.read.id));
  for (const id of Object.keys(chosen)) {
    if (!led.has(id)) throw domainErrors.validation("That read is not yours to hand over.");
  }
  const stmts: BatchItem<"sqlite">[] = [];
  const canceled: [readId: string, state: AccountRead["state"]][] = [];
  const handed: [readId: string, toUserId: string][] = [];
  for (const { read, candidates, suggested, state } of plan) {
    const pick = read.id in chosen ? chosen[read.id] : suggested;
    if (pick === null) {
      if (state !== "draft") canceled.push([read.id, state]);
      continue;
    }
    if (!candidates.some((c) => c.userId === pick)) {
      throw domainErrors.validation(`Pick someone who can take over ${read.title}.`);
    }
    stmts.push(...handOverStatements(db, { id: read.id, name: read.title }, userId, pick, true));
    handed.push([read.id, pick]);
  }
  return { stmts, canceled, handed };
}

/**
 * Rows a deletion removes before Better Auth's: read hand-overs, user-owned rows, then sign-in codes kept under the email. A read
 * nobody takes over is canceled first, as its leader would cancel it, so it stops selling and its paid seats are refunded before it
 * goes with the account; one already finished or canceled has its billing closed again, for what Stripe could not do then. Also
 * returns the hand-overs, whose payments follow the new leader once the rows are written.
 */
async function erasureStatements(
  db: Db,
  userId: string,
  successors: ClubSuccessors,
  billing: SeatBilling,
) {
  const plan = await handoverPlan(db, userId, successors, billing);
  const handover = plan.stmts;
  for (const [readId, state] of plan.canceled) {
    if (state === "finished") await billing.closeReadBilling(readId, "finished");
    else await cancelRead(db, { userId }, readId, billing);
  }
  const left = await billing.leaderLeaves(userId);
  // verification keys on the email (identifier), not the user id.
  const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
  const stmts: BatchItem<"sqlite">[] = [
    ...keepBeforeErasure(db, userId),
    ...handover,
    ...left,
    // A meeting they started in a club that stays is its leader's from now on: people may hold tickets to it.
    db
      .update(clubMeetings)
      .set({ createdBy: sql`(SELECT creator_id FROM clubs WHERE id = ${clubMeetings.clubId})` })
      .where(
        and(
          eq(clubMeetings.createdBy, userId),
          sql`EXISTS (SELECT 1 FROM clubs WHERE id = ${clubMeetings.clubId} AND creator_id != ${userId})`,
        ),
      ),
    // So is the thread of any meeting, with what everyone wrote in it.
    db
      .update(clubThreads)
      .set({ authorId: sql`(SELECT creator_id FROM clubs WHERE id = ${clubThreads.clubId})` })
      .where(
        and(
          eq(clubThreads.authorId, userId),
          isNotNull(clubThreads.meetingId),
          sql`EXISTS (SELECT 1 FROM clubs WHERE id = ${clubThreads.clubId} AND creator_id != ${userId})`,
        ),
      ),
    // A gift they claimed is spent: it does not open again for someone else, and is not its buyer's to take back.
    db
      .update(orders)
      .set({ status: CANCELED })
      .where(and(eq(orders.forUserId, userId), eq(orders.kind, "gift"), eq(orders.status, "paid"))),
    ...REGISTRY.map((entry) => entry.del(db, userId)),
    db.delete(books).where(uploadsOf(userId)),
    // Their own books close, as when a writer withdraws one: the daily clean-up deletes the files nobody has paid to read.
    db
      .update(books)
      .set({ withdrawnAt: new Date(), withdrawnBy: "writer" })
      .where(
        and(eq(books.addedBy, userId), eq(books.sourceType, "release"), isNull(books.withdrawnAt)),
      ),
    db.delete(books).where(importsOf(userId)),
    db.delete(authEvents).where(eq(authEvents.userId, userId)),
    ...(row?.email ? [db.delete(verification).where(eq(verification.identifier, row.email))] : []),
  ];
  return { stmts, handed: plan.handed };
}

/** The erasure and `more` in one D1 batch, so the rows are never half-deleted; then each handed-over read's payments follow its new leader. */
async function erase(
  db: Db,
  userId: string,
  successors: ClubSuccessors,
  billing: SeatBilling,
  more: BatchItem<"sqlite">[] = [],
) {
  const { stmts, handed } = await erasureStatements(db, userId, successors, billing);
  const all = [...stmts, ...more];
  if (all.length > 0) await db.batch(all as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  for (const [readId, toUserId] of handed) await billing.leaderChanged(readId, toUserId);
}

/** The reader's own deletion (Better Auth's deleteUser runs it first). */
export async function eraseAccountData(
  db: Db,
  userId: string,
  successors: ClubSuccessors,
  billing: SeatBilling,
): Promise<void> {
  await erase(db, userId, successors, billing);
}

export async function checkSuccessors(
  db: Db,
  userId: string,
  successors: ClubSuccessors,
  billing: SeatBilling,
): Promise<void> {
  await handoverPlan(db, userId, successors, billing);
}

/** GDPR erasure by an admin. */
export async function deleteAccount(
  db: Db,
  userId: string,
  successors: ClubSuccessors,
  billing: SeatBilling,
): Promise<void> {
  await erase(db, userId, successors, billing, [
    db.delete(session).where(eq(session.userId, userId)),
    db.delete(account).where(eq(account.userId, userId)),
    db.delete(passkey).where(eq(passkey.userId, userId)),
    db.delete(user).where(eq(user.id, userId)),
  ]);
}
