// Shelf state, custom shelves, reading goals and streaks, all user-scoped. Status writes go through domain/library.changeBookStatus, which also emits.
import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../db";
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
import { visibleTo } from "./catalog/books";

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

/** Reading opens a read-through or updates the open one; finished closes it, or records one if the book has none. */
export async function recordReadThrough(
  db: Db,
  userId: string,
  bookId: string,
  status: "reading" | "finished",
  now: Date,
  progressPct?: number,
): Promise<void> {
  const [last] = await db
    .select()
    .from(readThroughs)
    .where(and(eq(readThroughs.userId, userId), eq(readThroughs.bookId, bookId)))
    .orderBy(desc(readThroughs.startedAt));
  const open = last?.finishedAt ? null : last;
  const done = status === "finished";
  const pct = done ? 100 : progressPct;

  if (open) {
    const finishedAt = done ? (now < open.startedAt ? open.startedAt : now) : undefined;
    if (pct !== undefined) {
      await db
        .update(readThroughs)
        .set({ progressPct: pct, finishedAt })
        .where(eq(readThroughs.id, open.id));
    }
  } else if (!done || !last) {
    await db.insert(readThroughs).values({
      userId,
      bookId,
      startedAt: now,
      finishedAt: done ? now : null,
      progressPct: pct,
    });
  }
}

/** First write starts the book ('reading'); later writes update progress and never downgrade status. */
export async function upsertProgress(
  db: Db,
  userId: string,
  input: SaveProgressInput,
): Promise<UserBook> {
  const now = new Date();
  const existing = await getUserBook(db, userId, input.bookId);

  if (!existing) {
    const [row] = await db
      .insert(userBooks)
      .values({
        userId,
        bookId: input.bookId,
        status: "reading",
        progress: input.locator,
        progressPct: input.progressPct,
        startedAt: now,
      })
      .returning();
    await recordReadThrough(db, userId, input.bookId, "reading", now, input.progressPct);
    return row;
  }

  const [row] = await db
    .update(userBooks)
    .set({
      progress: input.locator,
      progressPct: input.progressPct,
      status: existing.status === "want" ? "reading" : existing.status,
      updatedAt: now,
    })
    .where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, input.bookId)))
    .returning();
  if (row.status === "reading") {
    await recordReadThrough(db, userId, input.bookId, "reading", now, input.progressPct);
  }
  return row;
}

export function statusTimestamp(status: UserBookStatus, now: Date): Partial<UserBook> {
  switch (status) {
    case "finished":
      return { finishedAt: now };
    case "paused":
      return { pausedAt: now };
    case "abandoned":
      return { abandonedAt: now };
    default:
      return {};
  }
}

export async function upsertStatus(
  db: Db,
  userId: string,
  bookId: string,
  status: UserBookStatus,
): Promise<{ row: UserBook; wasFinished: boolean }> {
  const now = new Date();
  const existing = await getUserBook(db, userId, bookId);
  const startsReading = status === "reading" || status === "finished";

  if (!existing) {
    const [row] = await db
      .insert(userBooks)
      .values({
        userId,
        bookId,
        status,
        startedAt: startsReading ? now : null,
        ...statusTimestamp(status, now),
      })
      .returning();
    if (startsReading) await recordReadThrough(db, userId, bookId, status, now);
    return { row, wasFinished: false };
  }

  const [row] = await db
    .update(userBooks)
    .set({
      status,
      startedAt: existing.startedAt ?? (startsReading ? now : null),
      ...statusTimestamp(status, now),
      updatedAt: now,
    })
    .where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, bookId)))
    .returning();
  if (startsReading) await recordReadThrough(db, userId, bookId, status, now);
  return { row, wasFinished: existing.status === "finished" };
}

export async function removeFromLibrary(db: Db, userId: string, bookId: string): Promise<boolean> {
  const rows = await db
    .delete(userBooks)
    .where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, bookId)))
    .returning({ id: userBooks.id });
  return rows.length > 0;
}

export async function listLibrary(
  db: Db,
  userId: string,
): Promise<
  (LibraryEntry & {
    finishedAt: Date | null;
    fileStatus: string | null;
    fileProblem: string | null;
  })[]
> {
  return db
    .select({
      bookId: userBooks.bookId,
      status: userBooks.status,
      progressPct: userBooks.progressPct,
      updatedAt: userBooks.updatedAt,
      finishedAt: userBooks.finishedAt,
      fileStatus: books.fileStatus,
      fileProblem: books.fileProblem,
      ...bookRef,
    })
    .from(userBooks)
    .innerJoin(books, eq(userBooks.bookId, books.id))
    .where(shelved(userId, userId))
    .orderBy(desc(userBooks.updatedAt));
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
    .select({
      bookId: userBooks.bookId,
      ...bookRef,
    })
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

export async function listOwnedBookIds(db: Db, userId: string): Promise<string[]> {
  const rows = await db
    .select({ bookId: userBooks.bookId })
    .from(userBooks)
    .where(eq(userBooks.userId, userId));
  return rows.map((r) => r.bookId);
}

export interface ReadSignalBook {
  bookId: string;
  title: string;
  author: string;
  subjects: string[] | null;
}

/** What suggestions are made from. They reach the model and other members of a club, so no upload is among them. */
export async function listFinishedForSignals(db: Db, userId: string): Promise<ReadSignalBook[]> {
  return db
    .select({
      bookId: userBooks.bookId,
      title: books.title,
      author: books.author,
      subjects: books.subjects,
    })
    .from(userBooks)
    .innerJoin(books, eq(books.id, userBooks.bookId))
    .where(shelved(userId, null, "finished"));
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

export async function countVocabularyToMaster(db: Db, userId: string): Promise<number> {
  return db.$count(vocabulary, and(eq(vocabulary.userId, userId), eq(vocabulary.mastered, false)));
}

export async function countVocabulary(db: Db, userId: string): Promise<number> {
  return db.$count(vocabulary, eq(vocabulary.userId, userId));
}

export async function listVocabulary(db: Db, userId: string): Promise<VocabularyEntry[]> {
  return db
    .select()
    .from(vocabulary)
    .where(eq(vocabulary.userId, userId))
    .orderBy(desc(vocabulary.lookedUpAt))
    .limit(500);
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
    .orderBy(customShelves.position, desc(customShelves.createdAt));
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

async function ownsShelf(db: Db, userId: string, shelfId: string): Promise<boolean> {
  const rows = await db
    .select({ id: customShelves.id })
    .from(customShelves)
    .where(and(eq(customShelves.id, shelfId), eq(customShelves.userId, userId)))
    .limit(1);
  return rows.length > 0;
}

export async function addBookToShelf(
  db: Db,
  userId: string,
  shelfId: string,
  bookId: string,
): Promise<boolean> {
  if (!(await ownsShelf(db, userId, shelfId))) return false;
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
  if (!(await ownsShelf(db, userId, shelfId))) return false;
  await db
    .delete(customShelfBooks)
    .where(and(eq(customShelfBooks.shelfId, shelfId), eq(customShelfBooks.bookId, bookId)));
  return true;
}

export async function listShelfBooks(
  db: Db,
  userId: string,
  shelfId: string,
): Promise<LibraryEntry[]> {
  if (!(await ownsShelf(db, userId, shelfId))) return [];
  return db
    .select({
      bookId: customShelfBooks.bookId,
      status: sql<string>`'shelf'`,
      progressPct: sql<number>`0`,
      updatedAt: customShelfBooks.addedAt,
      ...bookRef,
    })
    .from(customShelfBooks)
    .innerJoin(books, eq(customShelfBooks.bookId, books.id))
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
