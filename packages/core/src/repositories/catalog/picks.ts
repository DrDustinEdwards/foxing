// External book clubs (celebrity / retailer picks). Picks mostly reference in-copyright titles (community books), so the book join is NOT
// catalog-scoped; /books/:slug resolves community books too (noindex).
import type { PickClubPage, PickClubSummary } from "@foxing/types";
import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../../db";
import { cachedRead } from "../../kv-cache";
import { books, externalBookClubPicks as picks, externalBookClubs as clubs } from "../../schema";
import { visibleTo } from "./books";

const club = {
  slug: clubs.slug,
  name: clubs.name,
  shortName: clubs.shortName,
  description: clubs.description,
  curator: clubs.curator,
  logoUrl: clubs.logoUrl,
  focus: clubs.focus,
};
/** The picks shown: one whose book is not in the catalog has nothing to show. */
const published = and(
  eq(picks.clubId, clubs.id),
  eq(picks.isPublished, true),
  isNotNull(picks.bookId),
);

export function listExternalClubs(db: Db): Promise<PickClubSummary[]> {
  const pickCount = sql<number>`count(${picks.id})`;
  // Read by the nav on every page and by the picks page and sitemap; the club list changes when an admin publishes a pick.
  return cachedRead(db, "catalog:external-clubs:v1", 300, () =>
    db
      .select({ ...club, pickCount })
      .from(clubs)
      .leftJoin(picks, published)
      .where(eq(clubs.isActive, true))
      .groupBy(clubs.id)
      .orderBy(asc(clubs.sortOrder), desc(pickCount)),
  );
}

/** The clubs with something to read about: one with no published pick is an empty page. */
export async function listSitemapClubs(db: Db): Promise<Array<{ slug: string; updatedAt: Date }>> {
  const rows = await db
    .select({
      slug: clubs.slug,
      updatedAt: sql<number>`max(${clubs.createdAt}, max(${picks.updatedAt}))`,
    })
    .from(clubs)
    .innerJoin(picks, published)
    .where(eq(clubs.isActive, true))
    .groupBy(clubs.id)
    .orderBy(asc(clubs.slug));
  return rows.map((r) => ({ slug: r.slug, updatedAt: new Date(r.updatedAt) }));
}

export async function getClubBySlug(db: Db, slug: string): Promise<PickClubPage | null> {
  const [found] = await db
    .select({ id: clubs.id, ...club })
    .from(clubs)
    .where(and(eq(clubs.slug, slug), eq(clubs.isActive, true)))
    .limit(1);
  if (!found) return null;
  const rows = await db
    .select({
      id: picks.id,
      pickYear: picks.pickYear,
      pickMonth: picks.pickMonth,
      category: picks.category,
      curatorQuote: picks.curatorQuote,
      notes: picks.notes,
      officialUrl: picks.officialUrl,
      book: {
        slug: books.slug,
        title: books.title,
        author: books.author,
        coverUrl: books.coverUrl,
        publicationYear: books.publicationYear,
        yearLabel: books.yearLabel,
      },
    })
    .from(picks)
    .leftJoin(books, and(eq(books.id, picks.bookId), visibleTo(books.id, null)))
    .where(and(eq(picks.clubId, found.id), eq(picks.isPublished, true), isNotNull(picks.bookId)))
    .orderBy(
      sql`${picks.pickYear} desc nulls last`,
      sql`${picks.pickMonth} desc nulls last`,
      desc(picks.createdAt),
    );
  const { id: _, ...summary } = found;
  return { ...summary, pickCount: rows.length, picks: rows };
}
