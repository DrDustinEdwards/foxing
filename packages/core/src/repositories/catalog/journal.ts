// Public Journal reads are published-only.
import { pageEnvelope } from "capsomer/behavior/pagination";
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  inArray,
  isNotNull,
  lte,
  type SQL,
  sql,
} from "drizzle-orm";
import { clampPageSize } from "./page-size";
import type { Db } from "../../db";
import { books, journalPosts, journalSlugRedirects, profiles } from "../../schema";

const live = eq(journalPosts.isPublished, true);

export type JournalPost = typeof journalPosts.$inferSelect;

/** The focal point Carrel set on the cover's media file ("XxY"), or null, so a cropped cover keeps it in view. */
const coverFocus = sql<
  string | null
>`(SELECT m.focus FROM media m WHERE m.key = substr(${journalPosts.coverImageUrl}, instr(${journalPosts.coverImageUrl}, '/media/') + 7))`;

type JournalCard = {
  slug: string;
  title: string;
  excerpt: string | null;
  coverImageUrl: string | null;
  coverImageAlt: string | null;
  coverFocus: string | null;
  tags: string[] | null;
  featured: boolean;
  publishedAt: Date | null;
  readingTimeMinutes: number | null;
};

/** An excerpt is plain text and skips the Markdown that draws a post's typed "--" as a dash, so it is drawn here. */
const excerpt = sql<string | null>`replace(${journalPosts.excerpt}, '--', '—')`;

const CARD_COLUMNS = {
  slug: journalPosts.slug,
  title: journalPosts.title,
  excerpt,
  coverImageUrl: journalPosts.coverImageUrl,
  coverImageAlt: journalPosts.coverImageAlt,
  coverFocus,
  tags: journalPosts.tags,
  featured: journalPosts.featured,
  /** Null when Carrel hides the date. */
  publishedAt:
    sql<Date | null>`CASE WHEN ${journalPosts.showPublishedAt} THEN ${journalPosts.publishedAt} END`.mapWith(
      journalPosts.publishedAt,
    ),
  readingTimeMinutes: journalPosts.readingTimeMinutes,
} as const;

export type JournalListResult = {
  posts: JournalCard[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
};

export function listPublishedPosts(
  db: Db,
  opts: { page?: number; pageSize?: number } = {},
): Promise<JournalListResult> {
  return listPosts(db, live, opts.page, clampPageSize(opts.pageSize, 48, 12));
}

async function listPosts(
  db: Db,
  where: SQL | undefined,
  asked: number | undefined,
  pageSize: number,
): Promise<JournalListResult> {
  const [counted] = await db
    .select({ n: sql<number>`count(*)` })
    .from(journalPosts)
    .where(where);
  const { page, perPage, pageCount, total, offset } = pageEnvelope(
    asked ?? 1,
    pageSize,
    Number(counted?.n ?? 0),
  );

  const posts = await db
    .select(CARD_COLUMNS)
    .from(journalPosts)
    .where(where)
    .orderBy(desc(journalPosts.featured), desc(journalPosts.publishedAt), desc(journalPosts.id))
    .limit(perPage)
    .offset(offset);

  return { posts, total, page, pageSize: perPage, pageCount };
}

/** The book each post is about (the first one its text links to), by post slug: the Journal's index shows that book's painting. */
export async function postBooks(
  db: Db,
  slugs: string[],
): Promise<Map<string, { title: string; coverUrl: string }>> {
  const out = new Map<string, { title: string; coverUrl: string }>();
  if (slugs.length === 0) return out;
  // A post writes a book link as /book/<slug> or /books/<slug>: where each first stands, and the slug's text after it.
  const first = (path: string) => ({
    at: sql<number>`instr(${journalPosts.content}, ${path})`,
    text: sql<string>`substr(${journalPosts.content}, instr(${journalPosts.content}, ${path}) + ${path.length}, 120)`,
  });
  const [one, many] = [first("](/book/"), first("](/books/")];
  const linked = await db
    .select({
      slug: journalPosts.slug,
      at: one.at,
      text: one.text,
      atMany: many.at,
      textMany: many.text,
    })
    .from(journalPosts)
    .where(inArray(journalPosts.slug, slugs));
  const bookOf = new Map<string, string>();
  for (const { slug, at, text, atMany, textMany } of linked) {
    // The earlier of the two is the post's first book.
    const link = at && (!atMany || at < atMany) ? text : atMany ? textMany : "";
    const book = link.match(/^[a-z0-9-]+/)?.[0];
    if (book) bookOf.set(slug, book);
  }
  if (bookOf.size === 0) return out;
  const found = await db
    .select({ slug: books.slug, title: books.title, coverUrl: books.coverUrl })
    .from(books)
    // Only a catalog book: a reader's own upload stays theirs.
    .where(
      and(inArray(books.slug, [...new Set(bookOf.values())]), eq(books.sourceType, "catalog")),
    );
  for (const [slug, book] of bookOf) {
    const row = found.find((b) => b.slug === book);
    if (row?.coverUrl) out.set(slug, { title: row.title, coverUrl: row.coverUrl });
  }
  return out;
}

export async function getPostBySlug(
  db: Db,
  slug: string,
): Promise<(JournalPost & { coverFocus: string | null }) | null> {
  const rows = await db
    .select({ ...getTableColumns(journalPosts), excerpt, coverFocus })
    .from(journalPosts)
    .where(and(eq(journalPosts.slug, slug), live))
    .limit(1);
  return rows[0] ?? null;
}

/** Where a renamed post's old slug leads, only for a live post, so the 301 never ends at a 404. */
export async function getJournalSlugRedirect(db: Db, slug: string): Promise<string | null> {
  const [row] = await db
    .select({ toSlug: journalSlugRedirects.toSlug })
    .from(journalSlugRedirects)
    .innerJoin(journalPosts, eq(journalPosts.slug, journalSlugRedirects.toSlug))
    .where(and(eq(journalSlugRedirects.fromSlug, slug), live))
    .limit(1);
  return row?.toSlug ?? null;
}

export async function getJournalAuthor(
  db: Db,
  post: { authorId: string | null },
): Promise<string | null> {
  if (!post.authorId) return null;
  const [person] = await db
    .select({ displayName: profiles.displayName, username: profiles.username })
    .from(profiles)
    .where(eq(profiles.id, post.authorId))
    .limit(1);
  return person ? (person.displayName ?? person.username) : null;
}

export type JournalSeriesPart = JournalCard & { seriesPart: number | null };

/** Live posts of one series in reading order: by part number (unnumbered after), then publish date. */
export async function listJournalSeriesParts(db: Db, series: string): Promise<JournalSeriesPart[]> {
  return db
    .select({ ...CARD_COLUMNS, seriesPart: journalPosts.seriesPart })
    .from(journalPosts)
    .where(and(eq(journalPosts.series, series), live))
    .orderBy(
      sql`${journalPosts.seriesPart} IS NULL`,
      asc(journalPosts.seriesPart),
      asc(journalPosts.publishedAt),
    );
}

export async function listSitemapSeries(
  db: Db,
): Promise<Array<{ series: string; updatedAt: Date }>> {
  const rows = await db
    .select({
      series: journalPosts.series,
      updatedAt: sql<number>`MAX(${journalPosts.updatedAt})`,
    })
    .from(journalPosts)
    .where(and(isNotNull(journalPosts.series), live, eq(journalPosts.noindex, false)))
    .groupBy(journalPosts.series)
    .orderBy(asc(journalPosts.series));
  return rows.flatMap((r) =>
    r.series ? [{ series: r.series, updatedAt: new Date(Number(r.updatedAt)) }] : [],
  );
}

/** Whether a slug names a post taken down on purpose (trashed after going live): answers 410, not 404; a draft trashed before going live stays 404. */
export async function isJournalPostWithdrawn(
  db: Db,
  slug: string,
  now: Date = new Date(),
): Promise<boolean> {
  const [row] = await db
    .select({ id: journalPosts.id })
    .from(journalPosts)
    .where(
      and(
        eq(journalPosts.slug, slug),
        eq(journalPosts.isPublished, false),
        isNotNull(journalPosts.trashedAt),
        lte(journalPosts.publishedAt, now),
      ),
    )
    .limit(1);
  return Boolean(row);
}

export async function listPublishedSlugs(
  db: Db,
): Promise<Array<{ slug: string; updatedAt: Date }>> {
  const rows = await db
    .select({ slug: journalPosts.slug, updatedAt: journalPosts.updatedAt })
    .from(journalPosts)
    // A post Carrel marked noindex stays on the Journal but out of the sitemap.
    .where(and(live, eq(journalPosts.noindex, false)))
    .orderBy(desc(journalPosts.publishedAt));
  return rows.map((r) => ({ slug: r.slug, updatedAt: r.updatedAt ?? new Date(0) }));
}

/** The newest posts for the feed, as the Journal's own lists show them: a hidden date stays hidden and a typed "--" is a dash. */
export async function listRssPosts(db: Db, limit = 30): Promise<JournalCard[]> {
  return db
    .select(CARD_COLUMNS)
    .from(journalPosts)
    .where(live)
    .orderBy(desc(journalPosts.publishedAt))
    .limit(limit);
}

export type JournalTag = { tag: string; count: number };

export async function listTags(db: Db): Promise<JournalTag[]> {
  const rows = await db.all<{ tag: string; count: number }>(sql`
    SELECT je.value AS tag, COUNT(*) AS count
    FROM journal_posts, json_each(journal_posts.tags) je
    WHERE journal_posts.is_published = 1 AND je.value IS NOT NULL AND je.value != ''
    GROUP BY je.value
    ORDER BY count DESC, tag ASC
  `);
  return rows.map((r) => ({ tag: r.tag, count: Number(r.count) }));
}

export async function listSitemapTags(db: Db): Promise<Array<{ tag: string; updatedAt: Date }>> {
  const rows = await db.all<{ tag: string; updated_at: number }>(sql`
    SELECT je.value AS tag, MAX(journal_posts.updated_at) AS updated_at
    FROM journal_posts, json_each(journal_posts.tags) je
    WHERE journal_posts.is_published = 1 AND journal_posts.noindex = 0 AND je.value IS NOT NULL AND je.value != ''
    GROUP BY je.value
    ORDER BY tag ASC
  `);
  return rows.map((r) => ({ tag: r.tag, updatedAt: new Date(Number(r.updated_at)) }));
}

export function listPostsByTag(
  db: Db,
  tag: string,
  opts: { page?: number; pageSize?: number } = {},
): Promise<JournalListResult> {
  return listPosts(
    db,
    and(
      live,
      sql`EXISTS (SELECT 1 FROM json_each(${journalPosts.tags}) je WHERE je.value = ${tag})`,
    ),
    opts.page,
    clampPageSize(opts.pageSize, 48, 24),
  );
}
