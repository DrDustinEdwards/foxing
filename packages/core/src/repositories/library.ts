// Shelf state, custom shelves and saved words, all user-scoped. Status writes go through domain/library.changeBookStatus, which also emits.
import type * as W from "@foxing/types";
import { and, count, desc, eq, getTableColumns, isNotNull, sql, type SQL } from "drizzle-orm";
import { type Db, inList } from "../db";
import type { UserBookStatus } from "../enums";
import {
  books,
  customShelfBooks,
  customShelves,
  readThroughs,
  userBooks,
  vocabulary,
} from "../schema";
import type { SaveProgressInput } from "../validators/annotation";
import type { CreateShelfInput } from "../validators/library";
import { UPLOAD_COLUMNS, visibleTo } from "./catalog/books";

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

/** Another status this soon after finishing takes the finish back: a slip of the menu, not a second trip through the book. */
const SLIP_MS = 10 * 60_000;

/** Reading opens a read-through or updates the open one; finished closes it, or records one if the book has none; the rest only take back a slip. */
export async function recordReadThrough(
  db: Db,
  userId: string,
  bookId: string,
  status: UserBookStatus,
  now: Date,
  progressPct?: number,
): Promise<void> {
  const [last] = await db
    .select()
    .from(readThroughs)
    .where(and(eq(readThroughs.userId, userId), eq(readThroughs.bookId, bookId)))
    .orderBy(desc(readThroughs.startedAt))
    .limit(1);
  const done = status === "finished";
  const pct = done ? 100 : progressPct;
  const finished = last?.finishedAt;
  const slip = !done && !!finished && now.getTime() - finished.getTime() < SLIP_MS;

  if (last && (!finished || slip)) {
    // A slip reopens the trip, unless another write opened one meanwhile: only one may be open.
    const noOther = sql`NOT EXISTS (SELECT 1 FROM read_throughs o WHERE o.user_id = ${userId} AND o.book_id = ${bookId}
      AND o.finished_at IS NULL AND o.id != ${last.id})`;
    const finishedAt = done ? (now < last.startedAt ? last.startedAt : now) : null;
    if (pct !== undefined || slip) {
      await db
        .update(readThroughs)
        .set({ progressPct: pct, finishedAt })
        .where(and(eq(readThroughs.id, last.id), slip ? noOther : undefined));
    }
  } else if (status === "reading" || (done && !last)) {
    // Two saves at once open one trip: the second finds it open and leaves it.
    await db
      .insert(readThroughs)
      .values({
        userId,
        bookId,
        startedAt: now,
        finishedAt: done ? now : null,
        progressPct: pct,
      })
      .onConflictDoNothing();
  }
}

/** First write starts the book ('reading'), as it does for a book waiting to be read; later writes update progress and never downgrade status. */
export async function upsertProgress(
  db: Db,
  userId: string,
  input: SaveProgressInput,
): Promise<UserBook> {
  const now = new Date();
  const place = { progress: input.locator, progressPct: input.progressPct };
  const wanted = sql`${userBooks.status} = 'want'`;
  const [row] = await db
    .insert(userBooks)
    .values({ userId, bookId: input.bookId, status: "reading", startedAt: now, ...place })
    .onConflictDoUpdate({
      target: [userBooks.userId, userBooks.bookId],
      set: {
        ...place,
        status: sql`CASE WHEN ${wanted} THEN 'reading' ELSE ${userBooks.status} END`,
        startedAt: sql`CASE WHEN ${wanted} THEN coalesce(${userBooks.startedAt}, ${now.getTime()}) ELSE ${userBooks.startedAt} END`,
        updatedAt: now,
      },
    })
    .returning();
  if (row.status === "reading") {
    await recordReadThrough(db, userId, input.bookId, "reading", now, input.progressPct);
  }
  return row;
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
  const notUpload = visibleTo(userBooks.bookId, null);
  const rows = await db
    .delete(userBooks)
    .where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, bookId), notUpload))
    .returning({ id: userBooks.id });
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

export type VocabularyEntry = typeof vocabulary.$inferSelect;

/** Every word looked up, or those of them (not) mastered. */
export async function countVocabulary(db: Db, userId: string, mastered?: boolean): Promise<number> {
  const of = mastered === undefined ? undefined : eq(vocabulary.mastered, mastered);
  return db.$count(vocabulary, and(eq(vocabulary.userId, userId), of));
}

export async function listVocabulary(
  db: Db,
  userId: string,
): Promise<(VocabularyEntry & { bookTitle: string | null })[]> {
  return db
    .select({ ...getTableColumns(vocabulary), bookTitle: books.title })
    .from(vocabulary)
    .leftJoin(books, eq(books.id, vocabulary.bookId))
    .where(eq(vocabulary.userId, userId))
    .orderBy(desc(vocabulary.lookedUpAt));
}

export async function setVocabularyMastered(
  db: Db,
  userId: string,
  id: string,
  mastered: boolean,
): Promise<VocabularyEntry | null> {
  const [row] = await db
    .update(vocabulary)
    .set({ mastered, updatedAt: new Date() })
    .where(and(eq(vocabulary.id, id), eq(vocabulary.userId, userId)))
    .returning();
  return row ?? null;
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
