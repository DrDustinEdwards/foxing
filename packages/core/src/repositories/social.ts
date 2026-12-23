// Social data access: follows, close_friends, reading lists and the activity_events feed query. No authorization or event emission (domain/social.ts).
import { and, desc, eq, inArray, isNotNull, lt, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { PeopleList } from "@foxing/types";
import { type Db, inList, olderThan } from "../db";
import { uniqueSlug } from "@drdustinedwards/site-helpers/slug";
import {
  activityEvents,
  books,
  closeFriends,
  follows,
  notifications,
  profiles,
  readingListBooks,
  readingLists,
} from "../schema";
import { visibleTo } from "./catalog/books";
import { SUMMARY } from "./profiles";
import { DAY_MS } from "../time";

export type ReadingList = typeof readingLists.$inferSelect;
export type ReadingListBook = typeof readingListBooks.$inferSelect;
export type ActivityEvent = typeof activityEvents.$inferSelect;

export async function follow(db: Db, followerId: string, followingId: string): Promise<void> {
  await db.insert(follows).values({ followerId, followingId }).onConflictDoNothing();
}

export async function unfollow(db: Db, followerId: string, followingId: string): Promise<void> {
  await db
    .delete(follows)
    .where(and(eq(follows.followerId, followerId), eq(follows.followingId, followingId)));
}

export async function isFollowing(
  db: Db,
  followerId: string,
  followingId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ x: sql<number>`1` })
    .from(follows)
    .where(and(eq(follows.followerId, followerId), eq(follows.followingId, followingId)))
    .limit(1);
  return !!row;
}

export async function listFollowingIds(db: Db, userId: string): Promise<string[]> {
  const rows = await db
    .select({ id: follows.followingId })
    .from(follows)
    .where(eq(follows.followerId, userId));
  return rows.map((r) => r.id);
}

export async function listFollowerIds(db: Db, userId: string): Promise<string[]> {
  const rows = await db
    .select({ id: follows.followerId })
    .from(follows)
    .where(eq(follows.followingId, userId));
  return rows.map((r) => r.id);
}

export const countFollowers = (db: Db, userId: string): Promise<number> =>
  db.$count(follows, eq(follows.followingId, userId));

export const countFollowing = (db: Db, userId: string): Promise<number> =>
  db.$count(follows, eq(follows.followerId, userId));

// close_friends is a one-directional list the owner curates (friend_id is granted the owner's friends-only content): NOT symmetric, not the follows graph.

export async function addCloseFriend(db: Db, userId: string, friendId: string): Promise<void> {
  await db.insert(closeFriends).values({ userId, friendId }).onConflictDoNothing();
}

export async function removeCloseFriend(db: Db, userId: string, friendId: string): Promise<void> {
  await db
    .delete(closeFriends)
    .where(and(eq(closeFriends.userId, userId), eq(closeFriends.friendId, friendId)));
}

/** Whether `userId` keeps `friendId` on their close-friends list. */
export async function isCloseFriend(db: Db, userId: string, friendId: string): Promise<boolean> {
  return (
    (await db.$count(
      closeFriends,
      and(eq(closeFriends.userId, userId), eq(closeFriends.friendId, friendId)),
    )) > 0
  );
}

export async function listCloseFriendIds(db: Db, userId: string): Promise<string[]> {
  const rows = await db
    .select({ id: closeFriends.friendId })
    .from(closeFriends)
    .where(eq(closeFriends.userId, userId));
  return rows.map((r) => r.id);
}

/** Where each of a reader's lists is kept: the table, whose list a row is on, and who the row names. */
const PEOPLE = {
  following: { table: follows, owner: follows.followerId, person: follows.followingId },
  followers: { table: follows, owner: follows.followingId, person: follows.followerId },
  close: { table: closeFriends, owner: closeFriends.userId, person: closeFriends.friendId },
};

export async function listPeople(
  db: Db,
  userId: string,
  list: PeopleList,
  limit: number,
  offset: number,
) {
  const { table, owner, person } = PEOPLE[list];
  const followed = db
    .select({ id: follows.followingId })
    .from(follows)
    .where(eq(follows.followerId, userId));
  const close = db
    .select({ id: closeFriends.friendId })
    .from(closeFriends)
    .where(eq(closeFriends.userId, userId));
  return db
    .select({
      ...SUMMARY,
      isFollowing: inArray(profiles.id, followed).mapWith(Boolean) as SQL<boolean>,
      isClose: inArray(profiles.id, close).mapWith(Boolean) as SQL<boolean>,
    })
    .from(table)
    .innerJoin(profiles, eq(profiles.id, person))
    .where(eq(owner, userId))
    .orderBy(desc(table.createdAt), profiles.id)
    .limit(limit)
    .offset(offset);
}

export const countPeople = (db: Db, userId: string, list: PeopleList): Promise<number> =>
  db.$count(PEOPLE[list].table, eq(PEOPLE[list].owner, userId));

export async function listCloseFriendOfIds(db: Db, viewerId: string): Promise<string[]> {
  const rows = await db
    .select({ id: closeFriends.userId })
    .from(closeFriends)
    .where(eq(closeFriends.friendId, viewerId));
  return rows.map((r) => r.id);
}

export async function createList(
  db: Db,
  userId: string,
  input: {
    title: string;
    description?: string | null;
    coverUrl?: string | null;
    isPublic?: boolean;
  },
): Promise<ReadingList> {
  const [list] = await db
    .insert(readingLists)
    .values({
      userId,
      title: input.title,
      slug: await uniqueSlug(input.title, { fallback: "list" }),
      description: input.description ?? null,
      coverUrl: input.coverUrl ?? null,
      isPublic: input.isPublic ?? false,
    })
    .returning();
  return list;
}

export async function updateList(
  db: Db,
  listId: string,
  patch: {
    title?: string;
    description?: string | null;
    coverUrl?: string | null;
    isPublic?: boolean;
  },
): Promise<ReadingList | null> {
  const [row] = await db
    .update(readingLists)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(readingLists.id, listId))
    .returning();
  return row ?? null;
}

export async function deleteList(db: Db, listId: string): Promise<void> {
  await db.delete(readingLists).where(eq(readingLists.id, listId));
}

/** A reader's own list. A book club's "want to read" list is a row here too, kept in its maker's name, and is nobody's own. */
const personal = sql`NOT EXISTS (SELECT 1 FROM clubs c WHERE c.want_list_id = reading_lists.id)`;

export async function getListById(db: Db, listId: string): Promise<ReadingList | null> {
  const [row] = await db
    .select()
    .from(readingLists)
    .where(and(eq(readingLists.id, listId), personal))
    .limit(1);
  return row ?? null;
}

export async function listListsForUser(
  db: Db,
  userId: string,
  opts: { publicOnly?: boolean } = {},
): Promise<ReadingList[]> {
  const where = and(
    eq(readingLists.userId, userId),
    personal,
    opts.publicOnly ? eq(readingLists.isPublic, true) : undefined,
  );
  return db.select().from(readingLists).where(where).orderBy(desc(readingLists.updatedAt));
}

export interface ListSummary {
  listId: string;
  bookCount: number;
  covers: string[]; // up to four cover urls, in list order, for a preview stack
}

export async function listSummariesForUser(db: Db, userId: string): Promise<ListSummary[]> {
  const rows = await db
    .select({ listId: readingListBooks.listId, coverUrl: books.coverUrl })
    .from(readingListBooks)
    .innerJoin(
      readingLists,
      and(eq(readingLists.id, readingListBooks.listId), eq(readingLists.userId, userId), personal),
    )
    .innerJoin(books, eq(books.id, readingListBooks.bookId))
    .orderBy(readingListBooks.listId, readingListBooks.position, readingListBooks.addedAt);

  const map = new Map<string, { bookCount: number; covers: string[] }>();
  for (const r of rows) {
    let e = map.get(r.listId);
    if (!e) {
      e = { bookCount: 0, covers: [] };
      map.set(r.listId, e);
    }
    e.bookCount += 1;
    if (r.coverUrl && e.covers.length < 4) e.covers.push(r.coverUrl);
  }
  return [...map.entries()].map(([listId, v]) => ({ listId, ...v }));
}

export async function listBooks(
  db: Db,
  listId: string,
  viewerId: string | null,
): Promise<ReadingListBook[]> {
  return db
    .select()
    .from(readingListBooks)
    .where(and(eq(readingListBooks.listId, listId), visibleTo(readingListBooks.bookId, viewerId)))
    .orderBy(readingListBooks.position, readingListBooks.addedAt);
}

/** Lists stand in the order they last changed, and a book put on or taken off is a change. */
const touched = (db: Db, listId: string) =>
  db.update(readingLists).set({ updatedAt: new Date() }).where(eq(readingLists.id, listId));

export async function addBookToList(
  db: Db,
  listId: string,
  input: { bookId: string; position?: number; note?: string | null },
): Promise<ReadingListBook> {
  const insert = db
    .insert(readingListBooks)
    .values({
      listId,
      bookId: input.bookId,
      position: input.position ?? 0,
      note: input.note ?? null,
    })
    .onConflictDoNothing()
    .returning();
  const [[row]] = await db.batch([insert, touched(db, listId)]);
  if (row) return row;
  // Already on the list (a double tap or a retry): answer with the entry that is there.
  const [existing] = await db
    .select()
    .from(readingListBooks)
    .where(and(eq(readingListBooks.listId, listId), eq(readingListBooks.bookId, input.bookId)))
    .limit(1);
  return existing;
}

export async function removeBookFromList(db: Db, listId: string, bookId: string): Promise<void> {
  await db.batch([
    db
      .delete(readingListBooks)
      .where(and(eq(readingListBooks.listId, listId), eq(readingListBooks.bookId, bookId))),
    touched(db, listId),
  ]);
}

// Raw rows: visibility filtering per viewer happens in domain/social.ts (the pure resolver), so it stays unit-testable without D1.

// A row about a book keeps its title after the book is deleted, when nothing says any more whether it was an upload: nobody is shown it.
const ABOUT_A_BOOK = ["started_book", "finished_book", "rated", "reviewed"];
const activityFor = (viewerId: string | null) =>
  and(
    visibleTo(activityEvents.bookId, viewerId),
    or(isNotNull(activityEvents.bookId), notInArray(activityEvents.type, ABOUT_A_BOOK)),
  );

export async function listActivityByAuthors(
  db: Db,
  viewerId: string,
  authorIds: string[],
  opts: { cursor?: { at: number; id: string } | null; limit?: number } = {},
): Promise<ActivityEvent[]> {
  if (authorIds.length === 0) return [];
  const limit = Math.min(opts.limit ?? 40, 100);
  const conds = [inList(activityEvents.userId, authorIds), activityFor(viewerId)];
  if (opts.cursor)
    conds.push(
      olderThan(
        activityEvents.createdAt,
        activityEvents.id,
        new Date(opts.cursor.at),
        opts.cursor.id,
      ),
    );
  return db
    .select()
    .from(activityEvents)
    .where(and(...conds))
    .orderBy(desc(activityEvents.createdAt), desc(activityEvents.id))
    .limit(limit);
}

export async function listActivityForUser(
  db: Db,
  userId: string,
  viewerId: string | null,
  allowedVisibilities: string[],
  opts: { limit?: number } = {},
): Promise<ActivityEvent[]> {
  if (allowedVisibilities.length === 0) return [];
  return db
    .select()
    .from(activityEvents)
    .where(
      and(
        eq(activityEvents.userId, userId),
        inArray(activityEvents.visibility, allowedVisibilities),
        activityFor(viewerId),
      ),
    )
    .orderBy(desc(activityEvents.createdAt), desc(activityEvents.id))
    .limit(Math.min(opts.limit ?? 30, 100));
}

/** Activity and notices are kept a year. */
export async function pruneActivityAndNotices(db: Db, now = Date.now()): Promise<void> {
  const cutoff = new Date(now - 365 * DAY_MS);
  await db.batch([
    db.delete(activityEvents).where(lt(activityEvents.createdAt, cutoff)),
    db.delete(notifications).where(lt(notifications.createdAt, cutoff)),
  ]);
}
