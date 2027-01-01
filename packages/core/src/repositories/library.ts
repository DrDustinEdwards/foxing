// Shelf state and custom shelves, all user-scoped. Status writes go through domain/library.changeBookStatus, which also emits.
import type * as W from "@foxing/types";
import { and, count, desc, eq, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import { type Db, inList } from "../db";
import type { UserBookStatus } from "../enums";
import {
  activityEvents,
  books,
  customShelfBooks,
  customShelves,
  readThroughs,
  userBooks,
} from "../schema";
import type { SaveProgressInput } from "../validators/annotation";
import type { CreateShelfInput } from "../validators/library";
import { UPLOAD_COLUMNS, visibleTo } from "./catalog/books";
import { moveOpenTrip, recordReadThrough } from "./read-throughs";

const bookRef = {
  title: books.title,
  author: books.author,
  slug: books.slug,
  coverUrl: books.coverUrl,
};

export type UserBook = typeof userBooks.$inferSelect;
export type CustomShelf = typeof customShelves.$inferSelect;

export interface ProfileBook {
  bookId: string;
  title: string;
  author: string;
  slug: string;
  coverUrl: string | null;
}

export interface LibraryEntry extends ProfileBook {
  status: string;
  progressPct: number;
  updatedAt: Date;
}

/** The books on a reader's shelves that this viewer may know of, of one status or all of them. */
const shelved = (userId: string, viewerId: string | null, status?: UserBookStatus) =>
  and(
    eq(userBooks.userId, userId),
    status && eq(userBooks.status, status),
    visibleTo(userBooks.bookId, viewerId),
  );

export async function getUserBook(
  db: Db,
  userId: string,
  bookId: string,
): Promise<UserBook | null> {
  const rows = await db
    .select()
    .from(userBooks)
    .where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, bookId)))
    .limit(1);
  return rows[0] ?? null;
}

type Copy = Partial<Pick<UserBook, "pageCountOverride" | "format" | "audioMinutes">>;

/** What a reader says of their own copy of a book: only the values given change. */
export async function setCopy(db: Db, id: string, copy: Copy): Promise<void> {
  await db.update(userBooks).set(copy).where(eq(userBooks.id, id));
}

/**
 * First write starts the book ('reading'), as it does for a book waiting to be read; later writes update progress and never downgrade
 * status. A place said by hand, in a book with no text, has no locator; what they said of their copy is saved with it. The shelf row
 * and the open trip move together, so whoever reads one after the other never finds the trip behind. With `from`, they move only if
 * the shelf row is still that one, and null says another write came first.
 */
export async function upsertProgress(
  db: Db,
  userId: string,
  input: Omit<SaveProgressInput, "locator"> & { locator: SaveProgressInput["locator"] | null },
  { copy, from }: { copy?: Copy; from?: UserBook } = {},
): Promise<UserBook | null> {
  const now = new Date();
  const { bookId, progressPct } = input;
  const place = { progress: input.locator, progressPct, ...copy };
  const wanted = sql`${userBooks.status} = 'want'`;
  const shelf = db
    .insert(userBooks)
    .values({ userId, bookId, status: "reading", startedAt: now, ...place })
    .onConflictDoUpdate({
      target: [userBooks.userId, userBooks.bookId],
      set: {
        ...place,
        status: sql`CASE WHEN ${wanted} THEN 'reading' ELSE ${userBooks.status} END`,
        startedAt: sql`CASE WHEN ${wanted} THEN coalesce(${userBooks.startedAt}, ${now.getTime()}) ELSE ${userBooks.startedAt} END`,
        updatedAt: now,
      },
      setWhere:
        from &&
        and(eq(userBooks.updatedAt, from.updatedAt), eq(userBooks.progressPct, from.progressPct)),
    })
    .returning();
  const [[row], trips] = await db.batch([
    shelf,
    moveOpenTrip(db, userId, bookId, now, progressPct),
  ]);
  if (row?.status === "reading" && trips.length === 0) {
    await recordReadThrough(db, userId, bookId, "reading", now, progressPct);
  }
  return row ?? null;
}

/** The dates a status sets. One that moves on takes the last one's date with it: a book being read again is not a finished one. */
export const statusTimestamp = (status: UserBookStatus, now: Date) => ({
  finishedAt: status === "finished" ? now : null,
  pausedAt: status === "paused" ? now : null,
  abandonedAt: status === "abandoned" ? now : null,
});

export async function upsertStatus(
  db: Db,
  userId: string,
  bookId: string,
  status: UserBookStatus,
): Promise<{ row: UserBook; before: string | null }> {
  const now = new Date();
  const existing = await getUserBook(db, userId, bookId);
  const startsReading = status === "reading" || status === "finished";
  const set = { status, ...statusTimestamp(status, now) };
  const [row] = await db
    .insert(userBooks)
    .values({ userId, bookId, startedAt: startsReading ? now : null, ...set })
    .onConflictDoUpdate({
      target: [userBooks.userId, userBooks.bookId],
      set: {
        ...set,
        startedAt: startsReading
          ? sql`coalesce(${userBooks.startedAt}, ${now.getTime()})`
          : userBooks.startedAt,
        updatedAt: now,
      },
    })
    .returning();
  await recordReadThrough(db, userId, bookId, status, now);
  return { row, before: existing?.status ?? null };
}

/** An upload stays: off the shelf its file would be out of reach, so only removing the upload takes it away. */
export async function removeFromLibrary(db: Db, userId: string, bookId: string): Promise<boolean> {
  const theirs = (t: typeof userBooks | typeof readThroughs | typeof activityEvents) =>
    and(eq(t.userId, userId), eq(t.bookId, bookId), visibleTo(t.bookId, null));
  const [rows] = await db.batch([
    db.delete(userBooks).where(theirs(userBooks)).returning({ id: userBooks.id }),
    db.delete(readThroughs).where(theirs(readThroughs)),
    db
      .delete(activityEvents)
      .where(
        and(
          theirs(activityEvents),
          inArray(activityEvents.type, ["started_book", "finished_book"]),
        ),
      ),
  ]);
  return rows.length > 0;
}

const LIBRARY_ORDER: Record<W.LibrarySort, SQL> = {
  updated: desc(userBooks.updatedAt),
  title: sql`${books.title} COLLATE NOCASE`,
  author: sql`${books.author} COLLATE NOCASE`,
  finished: desc(userBooks.finishedAt),
};

export async function listLibrary(
  db: Db,
  userId: string,
  { status, sort }: { status: UserBookStatus; sort: W.LibrarySort },
  limit: number,
  offset: number,
) {
  return db
    .select({
      bookId: userBooks.bookId,
      status: userBooks.status,
      progressPct: userBooks.progressPct,
      updatedAt: userBooks.updatedAt,
      finishedAt: userBooks.finishedAt,
      readable: isNotNull(books.epubUrl).mapWith(Boolean) as SQL<boolean>,
      ...UPLOAD_COLUMNS,
      ...bookRef,
    })
    .from(userBooks)
    .innerJoin(books, eq(userBooks.bookId, books.id))
    .where(shelved(userId, userId, status))
    .orderBy(LIBRARY_ORDER[sort], userBooks.bookId)
    .limit(limit)
    .offset(offset);
}

/** Every book on the reader's shelves by its title, to find the one they name. */
export function shelfTitles(db: Db, userId: string) {
  return db
    .select({ id: books.id, title: books.title, author: books.author, status: userBooks.status })
    .from(userBooks)
    .innerJoin(books, eq(userBooks.bookId, books.id))
    .where(shelved(userId, userId))
    .orderBy(desc(userBooks.updatedAt));
}

/** The status of every book in the reader's library, by book. */
export async function libraryStatuses(db: Db, userId: string): Promise<Record<string, string>> {
  const rows = await db
    .select({ bookId: userBooks.bookId, status: userBooks.status })
    .from(userBooks)
    .where(shelved(userId, userId));
  return Object.fromEntries(rows.map((r) => [r.bookId, r.status]));
}

export async function countLibrary(db: Db, userId: string): Promise<Record<string, number>> {
  const rows = await db
    .select({ status: userBooks.status, n: count() })
    .from(userBooks)
    .where(shelved(userId, userId))
    .groupBy(userBooks.status);
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}

export async function countFinishedBooks(
  db: Db,
  userId: string,
  viewerId: string | null,
): Promise<number> {
  return db.$count(userBooks, shelved(userId, viewerId, "finished"));
}

export async function countReaders(db: Db, bookId: string): Promise<number> {
  return db.$count(userBooks, eq(userBooks.bookId, bookId));
}

export async function listFinishedBooks(
  db: Db,
  userId: string,
  viewerId: string | null,
  limit = 8,
): Promise<ProfileBook[]> {
  return db
    .select({ bookId: userBooks.bookId, ...bookRef })
    .from(userBooks)
    .innerJoin(books, eq(userBooks.bookId, books.id))
    .where(shelved(userId, viewerId, "finished"))
    .orderBy(desc(userBooks.updatedAt))
    .limit(limit);
}

export interface PublicShelf {
  id: string;
  name: string;
  bookCount: number;
}

export async function listPublicShelves(
  db: Db,
  userId: string,
  viewerId: string | null,
): Promise<PublicShelf[]> {
  const rows = await db
    .select({
      id: customShelves.id,
      name: customShelves.name,
      bookCount: sql<number>`count(${customShelfBooks.bookId})`,
    })
    .from(customShelves)
    .leftJoin(
      customShelfBooks,
      and(
        eq(customShelfBooks.shelfId, customShelves.id),
        visibleTo(customShelfBooks.bookId, viewerId),
      ),
    )
    .where(and(eq(customShelves.userId, userId), eq(customShelves.isPublic, true)))
    .groupBy(customShelves.id);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    bookCount: Number(r.bookCount),
  }));
}

export async function listCurrentlyReading(
  db: Db,
  userId: string,
  viewerId: string | null,
  limit = 6,
): Promise<LibraryEntry[]> {
  return db
    .select({
      bookId: userBooks.bookId,
      status: userBooks.status,
      progressPct: userBooks.progressPct,
      updatedAt: userBooks.updatedAt,
      ...bookRef,
    })
    .from(userBooks)
    .innerJoin(books, eq(userBooks.bookId, books.id))
    .where(shelved(userId, viewerId, "reading"))
    .orderBy(desc(userBooks.updatedAt))
    .limit(limit);
}

export const signalBook = {
  bookId: books.id,
  title: books.title,
  author: books.author,
  subjects: books.subjects,
  sourceType: books.sourceType,
  aiAllowed: books.aiAllowed,
};
export type SignalBook = Pick<
  typeof books.$inferSelect,
  "title" | "author" | "subjects" | "sourceType" | "aiAllowed"
> & { bookId: string };

/** What suggestions are made from. They reach other members of a club, so no upload is among them. */
export async function listFinishedForSignals(db: Db, userIds: string[]): Promise<SignalBook[]> {
  return db
    .select(signalBook)
    .from(userBooks)
    .innerJoin(books, eq(books.id, userBooks.bookId))
    .where(
      and(
        inList(userBooks.userId, userIds),
        eq(userBooks.status, "finished"),
        visibleTo(books.id, null),
      ),
    );
}

export interface FinishedStatBook {
  finishedAt: Date | null;
  subjects: string[] | null;
}

export async function listFinishedInRangeForStats(
  db: Db,
  userId: string,
  viewerId: string | null,
  startMs: number,
  endMs: number,
): Promise<FinishedStatBook[]> {
  return db
    .select({ finishedAt: readThroughs.finishedAt, subjects: books.subjects })
    .from(readThroughs)
    .innerJoin(books, eq(books.id, readThroughs.bookId))
    .where(
      and(
        eq(readThroughs.userId, userId),
        sql`${readThroughs.finishedAt} >= ${startMs} AND ${readThroughs.finishedAt} < ${endMs}`,
        visibleTo(books.id, viewerId),
      ),
    );
}

export async function listShelves(db: Db, userId: string): Promise<CustomShelf[]> {
  return db
    .select()
    .from(customShelves)
    .where(eq(customShelves.userId, userId))
    .orderBy(desc(customShelves.createdAt));
}

export async function createShelf(
  db: Db,
  userId: string,
  input: CreateShelfInput,
): Promise<CustomShelf> {
  const [row] = await db
    .insert(customShelves)
    .values({
      userId,
      name: input.name,
      description: input.description ?? null,
      isPublic: input.isPublic ?? false,
    })
    .returning();
  return row;
}

export async function deleteShelf(db: Db, userId: string, shelfId: string): Promise<boolean> {
  const rows = await db
    .delete(customShelves)
    .where(and(eq(customShelves.id, shelfId), eq(customShelves.userId, userId)))
    .returning({ id: customShelves.id });
  return rows.length > 0;
}

/** The reader's own shelf; null for anyone else's. */
export async function getShelf(
  db: Db,
  userId: string,
  shelfId: string,
): Promise<CustomShelf | null> {
  const [row] = await db
    .select()
    .from(customShelves)
    .where(and(eq(customShelves.id, shelfId), eq(customShelves.userId, userId)))
    .limit(1);
  return row ?? null;
}

export async function addBookToShelf(
  db: Db,
  userId: string,
  shelfId: string,
  bookId: string,
): Promise<boolean> {
  if (!(await getShelf(db, userId, shelfId))) return false;
  await db
    .insert(customShelfBooks)
    .values({ shelfId, bookId, addedAt: new Date() })
    .onConflictDoNothing();
  return true;
}

export async function removeBookFromShelf(
  db: Db,
  userId: string,
  shelfId: string,
  bookId: string,
): Promise<boolean> {
  if (!(await getShelf(db, userId, shelfId))) return false;
  await db
    .delete(customShelfBooks)
    .where(and(eq(customShelfBooks.shelfId, shelfId), eq(customShelfBooks.bookId, bookId)));
  return true;
}

export async function listShelfBooks(db: Db, userId: string, shelfId: string) {
  return db
    .select({
      bookId: customShelfBooks.bookId,
      progressPct: userBooks.progressPct,
      updatedAt: userBooks.updatedAt,
      readable: isNotNull(books.epubUrl).mapWith(Boolean) as SQL<boolean>,
      ...UPLOAD_COLUMNS,
      ...bookRef,
    })
    .from(customShelfBooks)
    .innerJoin(
      customShelves,
      and(eq(customShelves.id, customShelfBooks.shelfId), eq(customShelves.userId, userId)),
    )
    .innerJoin(books, eq(customShelfBooks.bookId, books.id))
    .leftJoin(userBooks, and(eq(userBooks.bookId, books.id), eq(userBooks.userId, userId)))
    .where(and(eq(customShelfBooks.shelfId, shelfId), visibleTo(books.id, userId)))
    .orderBy(desc(customShelfBooks.addedAt));
}

export async function shelfIdsForBook(db: Db, userId: string, bookId: string): Promise<string[]> {
  const rows = await db
    .select({ shelfId: customShelfBooks.shelfId })
    .from(customShelfBooks)
    .innerJoin(customShelves, eq(customShelfBooks.shelfId, customShelves.id))
    .where(and(eq(customShelves.userId, userId), eq(customShelfBooks.bookId, bookId)));
  return rows.map((r) => r.shelfId);
}
