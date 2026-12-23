// Catalog search over the trigram books_search index (catalog only). Trigrams give substring matching but not substitution-typo
// tolerance, so on zero strict matches we re-query with the term's trigrams OR'd and rank by bm25: a misspelled author still
// returns the right book.
import { ftsLiteral } from "@drdustinedwards/site-helpers/search";
import { slugify } from "@drdustinedwards/site-helpers/slug";
import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { clampPageSize } from "./page-size";
import type { Db } from "../../db";
import { type BookCard, getBooksByIds } from "./books";
import { resolveEra, resolveLength } from "./facets";
import { pageEnvelope } from "capsomer/behavior/pagination";

export type SearchResult = {
  books: BookCard[];
  total: number;
  fuzzy: boolean;
  page: number;
  pageSize: number;
  pageCount: number;
};

export type SearchFilters = {
  subject?: string | null;
  era?: string | null;
  length?: string | null;
};

export type AuthorHit = {
  author: string;
  authorSlug: string;
  bookCount: number;
};

function filterConditions(filters: SearchFilters): SQL[] {
  const conds: SQL[] = [];
  if (filters.subject) {
    conds.push(
      sql`EXISTS (SELECT 1 FROM book_subjects bs WHERE bs.book_id = b.id AND bs.subject = ${filters.subject})`,
    );
  }
  const era = resolveEra(filters.era);
  if (era) conds.push(sql`b.publication_year BETWEEN ${era.min} AND ${era.max}`);
  const length = resolveLength(filters.length);
  if (length) conds.push(sql`b.word_count BETWEEN ${length.min} AND ${length.max}`);
  return conds;
}

// A longer query is a pasted passage: every word of it would be one more term for the index to match.
const QUERY_MAX = 100;

/** Keep letters, digits, spaces. Everything else is an FTS operator we do not want. */
export function sanitize(q: string): string {
  return q
    .slice(0, QUERY_MAX)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(q: string): string[] {
  return q.split(" ").filter(Boolean);
}

/** Strict MATCH: tokens (>=3 chars) as FTS literals, ANDed. Quoting neutralizes FTS keywords. */
export function strictExpr(q: string): string | null {
  const usable = tokens(q).filter((t) => t.length >= 3);
  if (usable.length === 0) return null;
  return usable.map(ftsLiteral).join(" AND ");
}

export function fuzzyExpr(q: string): string | null {
  const grams = new Set<string>();
  for (const t of tokens(q)) {
    for (let i = 0; i + 3 <= t.length; i++) grams.add(t.slice(i, i + 3));
  }
  if (grams.size === 0) return null;
  return [...grams].map(ftsLiteral).join(" OR ");
}

type Match = { where: SQL; rank: SQL };

const byIndex = (expr: string): Match => ({
  where: sql`books_search MATCH ${expr}`,
  rank: sql`bm25(books_search)`,
});

/** The index knows nothing under three letters, so a query of short words alone ("It", "Oz") looks for titles with words that begin so. */
function strictMatch(q: string): Match {
  const expr = strictExpr(q);
  if (expr) return byIndex(expr);
  const words = tokens(q).map((t) => sql`' ' || books_search.title LIKE ${`% ${t}%`}`);
  return {
    where: sql.join(words, sql` AND `),
    rank: sql`length(books_search.title), books_search.title`,
  };
}

async function runMatch(
  db: Db,
  { where, rank }: Match,
  { page, ...filters }: SearchFilters & { page?: number },
  pageSize: number,
) {
  const conds = [where, sql`books_search.source_type = 'catalog'`, ...filterConditions(filters)];
  // books_search stays unaliased so bm25 resolves.
  const matched = sql`FROM books_search JOIN books b ON b.id = books_search.book_id
    WHERE ${sql.join(conds, sql` AND `)}`;
  const [{ n }] = await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n ${matched}`);
  const at = pageEnvelope(page ?? 1, pageSize, n);
  const rows = await db.all<{ id: string }>(
    sql`SELECT b.id ${matched} ORDER BY ${rank} LIMIT ${at.perPage} OFFSET ${at.offset}`,
  );
  const books = await getBooksByIds(
    db,
    rows.map((r) => r.id),
  );
  return { books, total: at.total, page: at.page, pageSize: at.perPage, pageCount: at.pageCount };
}

export async function searchCatalog(
  db: Db,
  rawQuery: string,
  { pageSize: size, ...opts }: { page?: number; pageSize?: number } & SearchFilters = {},
): Promise<SearchResult> {
  const pageSize = clampPageSize(size, 48, 24);
  const q = sanitize(rawQuery);
  if (!q) return { books: [], total: 0, fuzzy: false, page: 1, pageSize, pageCount: 1 };

  const strict = await runMatch(db, strictMatch(q), opts, pageSize);
  const loose = strict.total === 0 ? fuzzyExpr(q) : null;
  if (!loose) return { ...strict, fuzzy: false };
  const found = await runMatch(db, byIndex(loose), opts, pageSize);
  return { ...found, fuzzy: found.total > 0 };
}

/** The query as author_slug spells names, accents folded. D1 refuses a LIKE pattern over 50 bytes, and no author's name is that long. */
export function authorLike(q: string): string | null {
  const slug = slugify(sanitize(q));
  const like = `%${slug.replaceAll("-", "%")}%`;
  return !slug || like.length > 50 ? null : like;
}

/** Authors whose name contains the query, by catalog book count. Derived from books (no authors table), so a plain substring match. */
export async function searchAuthors(db: Db, rawQuery: string, limit = 8): Promise<AuthorHit[]> {
  const like = authorLike(rawQuery);
  if (!like) return [];
  const rows = await db.all<{ author: string; author_slug: string; n: number }>(sql`
    SELECT author, author_slug, COUNT(*) AS n
    FROM books
    WHERE source_type = 'catalog'
      AND author_slug LIKE ${like}
    GROUP BY author_slug
    ORDER BY n DESC, author ASC
    LIMIT ${limit}
  `);
  return rows.map((r) => ({
    author: r.author,
    authorSlug: r.author_slug,
    bookCount: Number(r.n),
  }));
}

export async function suggest(db: Db, rawQuery: string, limit = 8): Promise<BookCard[]> {
  const q = sanitize(rawQuery);
  return q ? (await runMatch(db, strictMatch(q), {}, limit)).books : [];
}
