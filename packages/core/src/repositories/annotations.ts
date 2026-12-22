// What a profile shows of a person's highlights. Notes are saved, changed and listed for their readers in domain/read-notes.ts and note-lists.ts.
import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../db";
import { annotations, bookChapters, books } from "../schema";

export type Annotation = typeof annotations.$inferSelect;

/** Count of a user's highlights; `publicOnly` never reveals private ones. */
export async function countHighlights(db: Db, userId: string, publicOnly = false): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(annotations)
    .where(
      and(
        eq(annotations.userId, userId),
        eq(annotations.type, "highlight"),
        publicOnly ? eq(annotations.visibility, "public") : undefined,
      ),
    );
  return Number(row?.n ?? 0);
}

export type AnnotationCard = {
  id: string;
  type: string;
  selectedText: string | null;
  body: string | null;
  color: string | null;
  chapter: string | null;
  sourceTitle: string | null;
  visibility: string;
  createdAt: Date;
  bookId: string | null;
  bookTitle: string | null;
  bookSlug: string | null;
  bookAuthor: string | null;
};

/** Annotations with their book's title, slug and author: the AnnotationCard columns. */
function selectCards(db: Db) {
  return db
    .select({
      id: annotations.id,
      type: annotations.type,
      selectedText: annotations.selectedText,
      body: annotations.body,
      color: annotations.color,
      chapter: bookChapters.title,
      sourceTitle: annotations.sourceTitle,
      visibility: annotations.visibility,
      createdAt: annotations.createdAt,
      bookId: annotations.bookId,
      bookTitle: books.title,
      bookSlug: books.slug,
      bookAuthor: books.author,
    })
    .from(annotations)
    .leftJoin(books, eq(annotations.bookId, books.id))
    .leftJoin(bookChapters, eq(annotations.chapterId, bookChapters.id));
}

export async function listPublicHighlights(
  db: Db,
  userId: string,
  limit = 6,
): Promise<AnnotationCard[]> {
  return selectCards(db)
    .where(
      and(
        eq(annotations.userId, userId),
        eq(annotations.type, "highlight"),
        eq(annotations.visibility, "public"),
      ),
    )
    .orderBy(desc(annotations.createdAt))
    .limit(limit);
}
