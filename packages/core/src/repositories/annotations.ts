// What a profile shows of a person's highlights. Notes are saved, changed and listed for their readers in domain/read-notes.ts and note-lists.ts.
import { and, desc, eq, sql, isNull } from "drizzle-orm";
import type { Db } from "../db";
import { annotations, books } from "../schema";
import { visibleTo } from "./catalog/books";

export type Annotation = typeof annotations.$inferSelect;

/** What a profile may show: a public highlight nobody holds or has taken down, and never one in an upload. */
const onProfile = and(
  eq(annotations.visibility, "public"),
  isNull(annotations.heldAt),
  isNull(annotations.removedAt),
  visibleTo(annotations.bookId, null),
);

/** Count of a user's highlights or notes; `publicOnly` never reveals private ones. */
const countOf =
  (type: "highlight" | "note") =>
  async (db: Db, userId: string, publicOnly = false): Promise<number> => {
    const [row] = await db
      .select({ n: sql<number>`count(*)` })
      .from(annotations)
      .where(
        and(
          eq(annotations.userId, userId),
          eq(annotations.type, type),
          publicOnly ? onProfile : undefined,
        ),
      );
    return Number(row?.n ?? 0);
  };
export const countHighlights = countOf("highlight");
export const countNotes = countOf("note");

export type AnnotationCard = {
  id: string;
  type: string;
  selectedText: string | null;
  body: string | null;
  color: string | null;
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
      sourceTitle: annotations.sourceTitle,
      visibility: annotations.visibility,
      createdAt: annotations.createdAt,
      bookId: annotations.bookId,
      bookTitle: books.title,
      bookSlug: books.slug,
      bookAuthor: books.author,
    })
    .from(annotations)
    .leftJoin(books, eq(annotations.bookId, books.id));
}

export async function listPublicHighlights(
  db: Db,
  userId: string,
  limit = 6,
): Promise<AnnotationCard[]> {
  return selectCards(db)
    .where(and(eq(annotations.userId, userId), eq(annotations.type, "highlight"), onProfile))
    .orderBy(desc(annotations.createdAt))
    .limit(limit);
}
