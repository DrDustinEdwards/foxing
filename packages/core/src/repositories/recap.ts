// Year in Reading reads: the books finished in a calendar year in the reader's own timezone (UTC without one). Ratings come from diaryRepo;
// the domain assembles the payload.
import { and, asc, count, desc, eq, gte, lt } from "drizzle-orm";
import type { Db } from "../db";
import { annotations, books, readThroughs } from "../schema";
import { visibleTo } from "./catalog/books";
import { periodRange } from "./goals";

export type FinishedBook = {
  bookId: string;
  title: string;
  author: string;
  slug: string;
  coverUrl: string | null;
  wordCount: number | null;
  finishedAt: Date | null;
};

export async function listFinishedInYear(
  db: Db,
  userId: string,
  viewerId: string | null,
  year: number,
  timezone: string | null = null,
): Promise<FinishedBook[]> {
  // The same local year as the recap's monthly chart (views/library finishedSpread) and the year goal, so the count and
  // the chart agree for a finish late on Dec 31 or early on Jan 1.
  const { start, end } = periodRange("year", year, null, null, timezone);
  return db
    .select({
      bookId: readThroughs.bookId,
      title: books.title,
      author: books.author,
      slug: books.slug,
      coverUrl: books.coverUrl,
      wordCount: books.wordCount,
      finishedAt: readThroughs.finishedAt,
    })
    .from(readThroughs)
    .innerJoin(books, eq(readThroughs.bookId, books.id))
    .where(
      and(
        eq(readThroughs.userId, userId),
        gte(readThroughs.finishedAt, start),
        lt(readThroughs.finishedAt, end),
        visibleTo(books.id, viewerId),
      ),
    )
    .orderBy(asc(readThroughs.finishedAt));
}

/** The book with the most of the reader's highlights made in that year. */
export async function mostHighlightedInYear(
  db: Db,
  userId: string,
  year: number,
  timezone: string | null = null,
): Promise<{ title: string; author: string; count: number } | null> {
  const { start, end } = periodRange("year", year, null, null, timezone);
  const highlights = count();
  const [row] = await db
    .select({ title: books.title, author: books.author, count: highlights })
    .from(annotations)
    .innerJoin(books, eq(annotations.bookId, books.id))
    .where(
      and(
        eq(annotations.userId, userId),
        eq(annotations.type, "highlight"),
        gte(annotations.createdAt, start),
        lt(annotations.createdAt, end),
      ),
    )
    .groupBy(books.id)
    .orderBy(desc(highlights), asc(books.title))
    .limit(1);
  return row ?? null;
}
