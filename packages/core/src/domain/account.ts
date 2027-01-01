// Account export and erasure from ONE registry of user-scoped tables, so they cannot drift. The completeness test
// (packages/core/test/account-export.test.ts) fails if a table with a foreign key to `user` is neither here nor excluded.
// Deletion is child-first. Two things go by D1's ON DELETE CASCADE alone: what the other reader wrote in a conversation that ends, and
// what others wrote in a club that ends with its leader's account.
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import { and, eq, getTableName, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { houseId } from "./book-forum";
import type { SeatBilling } from "./club-guards";
import { domainErrors } from "./errors";
import { type ClubSuccessors, handoverPlan } from "./read-handover";
import { cancelRead } from "./reads";
import { releasesForExport } from "./release-books";
import { keepReplies } from "./read-notes";
import { importsOf } from "./shelf-import";
import { uploadsOf } from "./uploads";
import type { Db } from "../db";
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
  connections,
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
import { countFinishedStmt } from "../repositories/reads";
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

/** A club's want list hangs on its leader's account with everyone's words on it: it is the club's, not theirs to export. */
const ownList = sql`${readingLists.id} NOT IN (SELECT want_list_id FROM clubs WHERE want_list_id IS NOT NULL)`;

const REGISTRY: Entry[] = [
  byParent(
    "customShelfBooks",
    customShelfBooks,
    customShelfBooks.shelfId,
    customShelves,
    customShelves.id,
    customShelves.userId,
  ),
  {
    ...byParent(
      "readingListBooks",
      readingListBooks,
      readingListBooks.listId,
      readingLists,
      readingLists.id,
      readingLists.userId,
    ),
    select: async (db, userId) => {
      const own = db
        .select({ id: readingLists.id })
        .from(readingLists)
        .where(and(eq(readingLists.userId, userId), ownList));
      return db.select().from(readingListBooks).where(inArray(readingListBooks.listId, own));
    },
  },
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
  // A book's forum is Foxing's, not its holder's: it is not theirs to export, and forumsPassOn moves it before this delete runs.
  {
    ...byColumn("clubs", clubs, clubs.creatorId),
    select: (db, userId) =>
      db
        .select()
        .from(clubs)
        .where(and(eq(clubs.creatorId, userId), eq(clubs.isForum, false))),
  },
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
  // Both ways on deletion. The reader's own only on export: who has them on a list, or blocked or reported them, is not theirs to see.
  {
    ...byEitherColumn("closeFriends", closeFriends, closeFriends.userId, closeFriends.friendId),
    select: byColumn("closeFriends", closeFriends, closeFriends.userId).select,
  },
  byColumn("writerRecommendations", writerRecommendations, writerRecommendations.writerId),
  {
    ...byEitherColumn("blocks", blocks, blocks.blockerId, blocks.blockedId),
    select: byColumn("blocks", blocks, blocks.blockerId).select,
  },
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
  {
    ...byColumn("readingLists", readingLists, readingLists.userId),
    select: (db, userId) =>
      db
        .select()
        .from(readingLists)
        .where(and(eq(readingLists.userId, userId), ownList)),
  },
  byColumn("activityEvents", activityEvents, activityEvents.userId),
  byColumn("notifications", notifications, notifications.userId),
  byColumn("pushTokens", pushTokens, pushTokens.userId),
  // Which assistants they connected, never the key.
  {
    ...byColumn("connections", connections, connections.userId),
    select: (db, userId) =>
      db
        .select({
          app: connections.app,
          name: connections.name,
          canWrite: connections.canWrite,
          createdAt: connections.createdAt,
          lastUsedAt: connections.lastUsedAt,
        })
        .from(connections)
        .where(eq(connections.userId, userId)),
  },
  byColumn("companionThreads", companionThreads, companionThreads.userId),
  byColumn("companionUsage", companionUsage, companionUsage.userId),
  byColumn("leaderAccounts", leaderAccounts, leaderAccounts.userId),
  // Financial records: exported, and kept without the person on deletion.
  {
    ...byColumn("orders", orders, orders.userId),
    del: (db, userId) => db.update(orders).set({ userId: null }).where(eq(orders.userId, userId)),
  },
  // Their uploads, and the books they typed in or imported. A book a read is on stays, and so does one listed for everyone.
  {
    key: "books",
    tableName: getTableName(books),
    select: (db, userId) =>
      db
        .select()
        .from(books)
        .where(and(eq(books.addedBy, userId), ne(books.sourceType, "release"))),
    del: (db, userId) => db.delete(books).where(or(uploadsOf(userId), importsOf(userId))),
  },
  // Each sign-in, with its device and place.
  byColumn("authEvents", authEvents, authEvents.userId),
  byColumn("profiles", profiles, profiles.id),
];

/** `releases` is not one table: a person's own books, each with its rights and chapter list. */
export const ACCOUNT_EXPORT_KEYS: string[] = [...REGISTRY.map((e) => e.key), "releases"];

export const USER_SCOPED_TABLE_NAMES: ReadonlySet<string> = new Set(
  REGISTRY.map((e) => e.tableName),
);

/** Tables that name a user and are left out on purpose: Better Auth's own rows (its deleteUser removes them), public content whose FK is ON DELETE SET NULL, so attribution is nulled and the content stays, and the payments of other people's orders, which name the read's leader and stay without them (a leader's own money is in their leader account and at Stripe). */
export const ACCOUNT_EXPORT_EXCLUDED: ReadonlySet<string> = new Set([
  getTableName(user),
  getTableName(session),
  getTableName(account),
  getTableName(verification),
  getTableName(passkey),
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

const leaderOf = (clubId: SQLiteColumn) => sql`(SELECT creator_id FROM clubs WHERE id = ${clubId})`;
const stays = (clubId: SQLiteColumn, userId: string) =>
  sql`EXISTS (SELECT 1 FROM clubs WHERE id = ${clubId} AND creator_id != ${userId})`;

/**
 * Every book's forum hangs on Foxing's own account (book-forum.ts), and a `clubs` row goes with its creator's account, readers' talk
 * and all. So the forums pass to the next house account first, and the only admin account cannot be deleted while it holds any.
 */
async function forumsPassOn(
  db: Db,
  userId: string,
  admins: ReadonlyArray<string>,
): Promise<BatchItem<"sqlite">[]> {
  const theirs = and(eq(clubs.creatorId, userId), eq(clubs.isForum, true));
  const heir = await houseId(db, admins, userId);
  if (heir) return [db.update(clubs).set({ creatorId: heir }).where(theirs)];
  const [held] = await db.select({ id: clubs.id }).from(clubs).where(theirs).limit(1);
  if (held) {
    throw domainErrors.conflict(
      "This account holds every book's talk page. Add another admin before deleting it.",
    );
  }
  return [];
}

/**
 * Rows a deletion removes before Better Auth's: read hand-overs, user-owned rows, then sign-in codes kept under the email. A read
 * nobody takes over is canceled first, as its leader would cancel it, so it stops selling and its paid seats are refunded before it
 * goes with the account. A finished one is refunded the same way, since its seats end too. Also returns the hand-overs, whose
 * payments follow the new leader once the rows are written.
 */
async function erasureStatements(
  db: Db,
  userId: string,
  successors: ClubSuccessors,
  billing: SeatBilling,
  admins: ReadonlyArray<string>,
) {
  const forums = await forumsPassOn(db, userId, admins);
  const plan = await handoverPlan(db, userId, successors, billing);
  const handover = plan.stmts;
  // Nothing may go on charging a card whose owner is gone. Here and not before: a deletion refused as not fresh, or by the two plans
  // above, has stopped nothing.
  await billing.buyerLeaves(userId);
  for (const [readId, state] of plan.canceled) {
    if (state === "finished") await billing.closeReadBilling(readId, "canceled");
    else await cancelRead(db, { userId }, readId, billing);
  }
  const left = await billing.leaderLeaves(userId);
  // verification keys on the email (identifier), not the user id.
  const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
  const stmts: BatchItem<"sqlite">[] = [
    ...forums,
    ...keepBeforeErasure(db, userId),
    countFinishedStmt(db, userId),
    ...handover,
    ...left,
    // What others took part in, in a club that stays, is its leader's from now on: a meeting people may hold tickets to, a poll with
    // its votes, a meeting's thread, a discussion others wrote in, and the club's want list.
    db
      .update(clubMeetings)
      .set({ createdBy: leaderOf(clubMeetings.clubId) })
      .where(and(eq(clubMeetings.createdBy, userId), stays(clubMeetings.clubId, userId))),
    db
      .update(clubPolls)
      .set({ createdBy: leaderOf(clubPolls.clubId) })
      .where(and(eq(clubPolls.createdBy, userId), stays(clubPolls.clubId, userId))),
    db
      .update(clubThreads)
      .set({
        authorId: leaderOf(clubThreads.clubId),
        authorGone: sql`${clubThreads.meetingId} IS NULL`,
      })
      .where(
        and(
          eq(clubThreads.authorId, userId),
          stays(clubThreads.clubId, userId),
          or(
            isNotNull(clubThreads.meetingId),
            sql`EXISTS (SELECT 1 FROM club_posts p WHERE p.thread_id = ${clubThreads.id} AND p.author_id != ${userId})`,
          ),
        ),
      ),
    db
      .update(readingLists)
      .set({ userId: sql`(SELECT creator_id FROM clubs WHERE want_list_id = ${readingLists.id})` })
      .where(
        and(
          eq(readingLists.userId, userId),
          sql`EXISTS (SELECT 1 FROM clubs WHERE want_list_id = ${readingLists.id} AND creator_id != ${userId})`,
        ),
      ),
    // An answer to what they wrote is its own writer's, and stays without it.
    keepReplies(db, userId),
    db
      .update(clubPosts)
      .set({ parentPostId: null })
      .where(
        sql`author_id != ${userId} AND parent_post_id IN (SELECT p.id FROM club_posts p WHERE p.author_id = ${userId})`,
      ),
    // A gift they claimed is spent: it does not open again for someone else, and is not its buyer's to take back.
    db
      .update(orders)
      .set({ status: CANCELED })
      .where(and(eq(orders.forUserId, userId), eq(orders.kind, "gift"), eq(orders.status, "paid"))),
    ...REGISTRY.map((entry) => entry.del(db, userId)),
    // Their own books close, as when a writer withdraws one: the daily clean-up deletes the files nobody has paid to read.
    db
      .update(books)
      .set({ withdrawnAt: new Date(), withdrawnBy: "writer" })
      .where(
        and(eq(books.addedBy, userId), eq(books.sourceType, "release"), isNull(books.withdrawnAt)),
      ),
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
  admins: ReadonlyArray<string>,
  more: BatchItem<"sqlite">[] = [],
) {
  const { stmts, handed } = await erasureStatements(db, userId, successors, billing, admins);
  const all = [...stmts, ...more];
  if (all.length > 0) await db.batch(all as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  for (const [readId, toUserId] of handed) await billing.leaderChanged(readId, toUserId);
}

/** The reader's own deletion (Better Auth's deleteUser runs it first). `admins` is the admin list, whose next account takes the forums. */
export async function eraseAccountData(
  db: Db,
  userId: string,
  successors: ClubSuccessors,
  billing: SeatBilling,
  admins: ReadonlyArray<string>,
): Promise<void> {
  await erase(db, userId, successors, billing, admins);
}

export async function checkSuccessors(
  db: Db,
  userId: string,
  successors: ClubSuccessors,
  billing: SeatBilling,
  admins: ReadonlyArray<string>,
): Promise<void> {
  await forumsPassOn(db, userId, admins);
  await handoverPlan(db, userId, successors, billing);
}

/** GDPR erasure by an admin. */
export async function deleteAccount(
  db: Db,
  userId: string,
  successors: ClubSuccessors,
  billing: SeatBilling,
  admins: ReadonlyArray<string>,
): Promise<void> {
  await erase(db, userId, successors, billing, admins, [
    db.delete(session).where(eq(session.userId, userId)),
    db.delete(account).where(eq(account.userId, userId)),
    db.delete(passkey).where(eq(passkey.userId, userId)),
    db.delete(user).where(eq(user.id, userId)),
  ]);
}
