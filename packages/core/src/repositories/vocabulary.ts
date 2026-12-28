// The words a reader saved from the dictionary, theirs alone.
import { and, desc, eq, getTableColumns } from "drizzle-orm";
import type { Db } from "../db";
import { books, vocabulary } from "../schema";

type SavedWord = typeof vocabulary.$inferSelect;

/** Every word looked up, or those of them (not) mastered. */
export async function countSavedWords(db: Db, userId: string, mastered?: boolean): Promise<number> {
  const of = mastered === undefined ? undefined : eq(vocabulary.mastered, mastered);
  return db.$count(vocabulary, and(eq(vocabulary.userId, userId), of));
}

export async function listWords(
  db: Db,
  userId: string,
): Promise<(SavedWord & { bookTitle: string | null })[]> {
  return db
    .select({ ...getTableColumns(vocabulary), bookTitle: books.title })
    .from(vocabulary)
    .leftJoin(books, eq(books.id, vocabulary.bookId))
    .where(eq(vocabulary.userId, userId))
    .orderBy(desc(vocabulary.lookedUpAt));
}

export async function setMastered(
  db: Db,
  userId: string,
  id: string,
  mastered: boolean,
): Promise<SavedWord | null> {
  const [row] = await db
    .update(vocabulary)
    .set({ mastered, updatedAt: new Date() })
    .where(and(eq(vocabulary.id, id), eq(vocabulary.userId, userId)))
    .returning();
  return row ?? null;
}

export async function deleteWord(db: Db, userId: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(vocabulary)
    .where(and(eq(vocabulary.id, id), eq(vocabulary.userId, userId)))
    .returning({ id: vocabulary.id });
  return rows.length > 0;
}
