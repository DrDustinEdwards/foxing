// Catalog search over two indexes. books_words matches whole words in the title, author and description, so a character
// ("Captain Ahab") finds the book. books_search matches parts of words in the title, author and genres, and ranks after it.
// With no match in either, the term's trigrams are OR'd over books_search: a misspelled author still returns the right book.
import { ftsLiteral } from "@drdustinedwards/site-helpers/search";
import { slugify } from "@drdustinedwards/site-helpers/slug";
import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { clampPageSize } from "./page-size";
import type { Db } from "../../db";
import { readIsbn } from "../../domain/isbn";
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

/** Strict MATCH: tokens (>=3 chars) as FTS literals, ANDed. Quoting neutralizes FTS keywords. `typing`: the last word may be unfinished. */
export function strictExpr(q: string, typing = false): string | null {
  const usable = tokens(q).filter((t) => t.length >= 3);
  if (usable.length === 0) return null;
  return usable.map(ftsLiteral).join(" AND ") + (typing ? "*" : "");
}

export function fuzzyExpr(q: string): string | null {
  const grams = new Set<string>();
  for (const t of tokens(q)) {
    for (let i = 0; i + 3 <= t.length; i++) grams.add(t.slice(i, i + 3));
  }
  if (grams.size === 0) return null;
  return [...grams].map(ftsLiteral).join(" OR ");
}

/** A SELECT of book_id and score, best (lowest) score first. */
type Hits = SQL;

const byTrigram = (expr: string): Hits =>
  sql`SELECT book_id, bm25(books_search) AS score FROM books_search WHERE books_search MATCH ${expr}`;

/** The indexes know little under three letters, so a query of short words alone ("It", "Oz") looks for titles with words that begin so. */
function strictHits(q: string, typing = false): Hits {
  const expr = strictExpr(q, typing);
  // A title or author outweighs a mention in the description; -1000 puts any whole word ahead of any part of one.
  if (expr)
    return sql`SELECT book_id, MIN(score) AS score FROM (
      SELECT book_id, bm25(books_words, 10, 8, 1) - 1000 AS score FROM books_words WHERE books_words MATCH ${expr}
      UNION ALL ${byTrigram(expr)}
    ) GROUP BY book_id`;
  const words = tokens(q).map((t) => sql`' ' || title LIKE ${`% ${t}%`}`);
  return sql`SELECT book_id, length(title) AS score FROM books_search WHERE ${sql.join(words, sql` AND `)}`;
}

/** The book titled as the query says goes first, whatever else mentions the words: case and a leading article aside. */
function titled(rawQuery: string): SQL {
  const bare = rawQuery
    .slice(0, QUERY_MAX)
    .trim()
    .toLowerCase()
    .replace(/^(the|a|an)\s+/, "");
  return sql`lower(b.title) IN (${bare}, ${`the ${bare}`}, ${`a ${bare}`}, ${`an ${bare}`})`;
}

async function runMatch(
  db: Db,
  hits: Hits,
  first: SQL,
  { page, shared, ...filters }: SearchFilters & { page?: number; shared?: boolean },
  pageSize: number,
) {
  // `shared` adds the community books readers have added, which Foxing holds no text for; one reader's own book is never found.
  const held = shared
    ? sql`(b.source_type = 'catalog' OR b.source = 'community')`
    : sql`b.source_type = 'catalog'`;
  const conds = [held, ...filterConditions(filters)];
  const matched = sql`FROM (${hits}) h JOIN books b ON b.id = h.book_id
    WHERE ${sql.join(conds, sql` AND `)}`;
  const [{ n }] = await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n ${matched}`);
  const at = pageEnvelope(page ?? 1, pageSize, n);
  const rows = await db.all<{ id: string }>(
    sql`SELECT b.id ${matched} ORDER BY ${first} DESC, h.score, b.title LIMIT ${at.perPage} OFFSET ${at.offset}`,
  );
  const books = await getBooksByIds(
    db,
    rows.map((r) => r.id),
    shared,
  );
  return { books, total: at.total, page: at.page, pageSize: at.perPage, pageCount: at.pageCount };
}

/** A misspelled title or author comes first among the closest books; past the first few they only share letters with the query. */
const CLOSEST = 8;

export async function searchCatalog(
  db: Db,
  rawQuery: string,
  {
    pageSize: size,
    ...opts
  }: { page?: number; pageSize?: number; shared?: boolean } & SearchFilters = {},
): Promise<SearchResult> {
  const pageSize = clampPageSize(size, 48, 24);
  const q = sanitize(rawQuery);
  if (!q) return { books: [], total: 0, fuzzy: false, page: 1, pageSize, pageCount: 1 };

  // An ISBN is one book and no words: the book that has it, in either length, or nothing.
  const isbn = readIsbn(rawQuery);
  const hits = isbn
    ? sql`SELECT id AS book_id, 0 AS score FROM books WHERE isbn13 = ${isbn.isbn13} OR isbn = ${isbn.isbn}`
    : strictHits(q);
  const first = titled(rawQuery);
  const strict = await runMatch(db, hits, first, opts, pageSize);
  const loose = strict.total === 0 && !isbn ? fuzzyExpr(q) : null;
  if (!loose) return { ...strict, fuzzy: false };
  const few = Math.min(pageSize, CLOSEST);
  const { books } = await runMatch(db, byTrigram(loose), first, { ...opts, page: 1 }, few);
  const total = books.length;
  return { books, total, fuzzy: total > 0, page: 1, pageSize: few, pageCount: 1 };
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
  if (!q) return [];
  return (await runMatch(db, strictHits(q, true), titled(rawQuery), { shared: true }, limit)).books;
}
