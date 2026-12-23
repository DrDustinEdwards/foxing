// book_awards rows group by award_slug into award pages; only catalog titles are listed.
import type { AwardDetail, AwardSummary } from "@foxing/types";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../../db";
import { bookAwards, books } from "../../schema";
import { CARD_COLUMNS, toCard } from "./books";

const award = {
  slug: bookAwards.awardSlug,
  name: bookAwards.awardName,
  scope: bookAwards.scope,
};

export function getBookAwards(db: Db, bookId: string) {
  return db
    .select({
      awardSlug: bookAwards.awardSlug,
      awardName: bookAwards.awardName,
      year: bookAwards.year,
      distinction: bookAwards.distinction,
    })
    .from(bookAwards)
    .where(eq(bookAwards.bookId, bookId))
    .orderBy(desc(bookAwards.year));
}

export function listAwards(db: Db): Promise<AwardSummary[]> {
  const count = sql<number>`count(*)`;
  return db
    .select({ ...award, scope: sql<string | null>`max(${bookAwards.scope})`, count })
    .from(bookAwards)
    .innerJoin(books, eq(books.id, bookAwards.bookId))
    .where(eq(books.sourceType, "catalog"))
    .groupBy(bookAwards.awardSlug)
    .orderBy(desc(count), asc(bookAwards.awardName));
}

export async function listSitemapAwards(db: Db): Promise<Array<{ slug: string; updatedAt: Date }>> {
  const rows = await db
    .select({
      slug: bookAwards.awardSlug,
      updatedAt: sql<number>`max(max(${books.updatedAt}), max(${bookAwards.createdAt}))`,
    })
    .from(bookAwards)
    .innerJoin(books, eq(books.id, bookAwards.bookId))
    .where(eq(books.sourceType, "catalog"))
    .groupBy(bookAwards.awardSlug)
    .orderBy(asc(bookAwards.awardSlug));
  return rows.map((r) => ({ slug: r.slug, updatedAt: new Date(r.updatedAt) }));
}

export async function getAwardBySlug(db: Db, slug: string): Promise<AwardDetail | null> {
  const rows = await db
    .select({
      ...award,
      year: bookAwards.year,
      distinction: bookAwards.distinction,
      book: CARD_COLUMNS,
    })
    .from(bookAwards)
    .innerJoin(books, eq(books.id, bookAwards.bookId))
    .where(and(eq(bookAwards.awardSlug, slug), eq(books.sourceType, "catalog")))
    .orderBy(desc(bookAwards.year), asc(books.title));
  const [first] = rows;
  if (!first) return null;
  return {
    slug,
    name: first.name,
    scope: first.scope,
    entries: rows.map((r) => ({
      year: r.year,
      distinction: r.distinction,
      book: toCard(r.book),
    })),
  };
}
