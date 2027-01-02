// Lists are of catalog books alone; the reads of one book (getBookByIdOrSlug, getBookById) return any kind its viewer may see, and
// the caller decides. Readability is derived, never a column: a card is readable when its book has a file (toCard), and the public
// book page asks that it be a catalog book too (isReadable).
import { and, asc, type Column, desc, eq, gt, isNotNull, ne, or, type SQL, sql } from "drizzle-orm";
import { pageEnvelope } from "capsomer/behavior/pagination";
import { clampPageSize } from "./page-size";
import { type Db, inList, notInList } from "../../db";
import { bookAwards, books, userBooks } from "../../schema";
import { resolveEra, resolveLength, toGenres } from "./facets";

export type Book = typeof books.$inferSelect;

/**
 * The one rule for an uploaded book: it is its uploader's alone. Every query that shows a book, or a row about one, to somebody
 * carries it, by the column that names the book. A null viewer is a signed-out visitor, and anything public or sent out of Foxing.
 */
export const visibleTo = (bookId: Column | SQL, viewerId: string | null): SQL =>
  sql`NOT EXISTS (SELECT 1 FROM books up WHERE up.id = ${bookId} AND up.source_type = 'upload'
    AND coalesce(up.added_by = ${viewerId}, 0) = 0)`;

/** How a reader's own upload stands. Null for any other book: a release's chapter import uses the same columns. */
const ofUpload = (column: Column) =>
  sql<string | null>`CASE WHEN ${books.sourceType} = 'upload' THEN ${column} END`;
export const UPLOAD_COLUMNS = {
  fileStatus: ofUpload(books.fileStatus),
  fileProblem: ofUpload(books.fileProblem),
};

/** What every listing of a book shows. */
const LISTED_COLUMNS = {
  id: books.id,
  slug: books.slug,
  title: books.title,
  author: books.author,
  authorSlug: books.authorSlug,
  coverUrl: books.coverUrl,
  publicationYear: books.publicationYear,
  yearLabel: books.yearLabel,
} as const;

export const CARD_COLUMNS = { ...LISTED_COLUMNS, epubUrl: books.epubUrl } as const;

export type BookCard = {
  id: string;
  slug: string;
  title: string;
  author: string;
  authorSlug: string | null;
  coverUrl: string | null;
  publicationYear: number | null;
  yearLabel: string | null;
  readable: boolean;
};

export function toCard(row: {
  id: string;
  slug: string;
  title: string;
  author: string;
  authorSlug: string | null;
  coverUrl: string | null;
  publicationYear: number | null;
  yearLabel: string | null;
  epubUrl: string | null;
}): BookCard {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    author: row.author,
    authorSlug: row.authorSlug,
    coverUrl: row.coverUrl,
    publicationYear: row.publicationYear,
    yearLabel: row.yearLabel,
    readable: !!row.epubUrl,
  };
}

export function isReadable(book: Pick<Book, "sourceType" | "epubUrl">): boolean {
  return book.sourceType === "catalog" && !!book.epubUrl;
}

export type BrowseParams = {
  subject?: string;
  era?: string;
  length?: string;
  sort?: "awards" | "title" | "year-desc" | "year-asc";
  page?: number;
  pageSize?: number;
};

export type BrowseResult = {
  books: BookCard[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
};

function browseConditions(params: BrowseParams) {
  // With a subject, start from the subject's index entries and look each book up by id. Left alone, SQLite (no
  // statistics on D1) walks every catalog book and probes book_subjects for each, reading the whole catalog on
  // every genre page. The unary plus on source_type keeps it from choosing that index instead, the documented
  // way to disable one (sqlite.org/optoverview.html, "Disabling Automatic Index Use").
  const conds = [
    params.subject ? sql`+${books.sourceType} = 'catalog'` : eq(books.sourceType, "catalog"),
  ];
  if (params.subject) {
    conds.push(
      sql`${books.id} IN (SELECT book_id FROM book_subjects WHERE subject = ${params.subject})`,
    );
  }
  const era = resolveEra(params.era);
  if (era) {
    conds.push(sql`${books.publicationYear} BETWEEN ${era.min} AND ${era.max}`);
  }
  const length = resolveLength(params.length);
  if (length) {
    conds.push(sql`${books.wordCount} BETWEEN ${length.min} AND ${length.max}`);
  }
  return and(...conds);
}

export async function listBooks(db: Db, params: BrowseParams = {}): Promise<BrowseResult> {
  const pageSize = clampPageSize(params.pageSize, 60, 24);
  const where = browseConditions(params);

  const order =
    params.sort === "year-desc"
      ? [sql`${books.publicationYear} DESC NULLS LAST`, asc(books.title), asc(books.id)]
      : params.sort === "year-asc"
        ? [sql`${books.publicationYear} ASC NULLS LAST`, asc(books.title), asc(books.id)]
        : [
            ...(params.sort === "awards"
              ? [
                  sql`EXISTS (SELECT 1 FROM ${bookAwards} WHERE ${bookAwards.bookId} = ${books.id} AND ${bookAwards.scope} = 'work') DESC`,
                ]
              : []),
            asc(sql`${books.title} COLLATE NOCASE`),
            asc(books.id),
          ];

  const [{ count }] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(books)
    .where(where);
  const { page, perPage, pageCount, total, offset } = pageEnvelope(
    params.page ?? 1,
    pageSize,
    Number(count),
  );

  const rows = await db
    .select(CARD_COLUMNS)
    .from(books)
    .where(where)
    .orderBy(...order)
    .limit(perPage)
    .offset(offset);

  return { books: rows.map(toCard), total, page, pageSize: perPage, pageCount };
}

/** Books to offer, a different few each day: the day turns a fixed shuffle of the catalog (or of one length), in one query. */
export function listDayBooks(db: Db, day: number, limit: number, length?: string) {
  return db
    .select({ ...LISTED_COLUMNS, wordCount: books.wordCount })
    .from(books)
    .where(browseConditions({ length }))
    .orderBy(sql`(rowid * 7919 + ${day} * 802) % 1009`, asc(books.id))
    .limit(limit);
}

/** A book by its id or its slug in one read (a page's address may carry either); an id match wins. */
export async function getBookByIdOrSlug(
  db: Db,
  idOrSlug: string,
  viewerId: string | null,
): Promise<Book | null> {
  const rows = await db
    .select()
    .from(books)
    .where(and(or(eq(books.id, idOrSlug), eq(books.slug, idOrSlug)), visibleTo(books.id, viewerId)))
    .orderBy(sql`case when ${books.id} = ${idOrSlug} then 0 else 1 end`)
    .limit(1);
  return rows[0] ?? null;
}

/** A book with a public page, community books included. A release has none: it is found through the reads of it. */
export async function getPublicBook(db: Db, idOrSlug: string): Promise<Book | null> {
  const book = await getBookByIdOrSlug(db, idOrSlug, null);
  return book?.sourceType === "release" ? null : book;
}

export async function getBookById(
  db: Db,
  id: string,
  viewerId: string | null,
): Promise<Book | null> {
  const rows = await db
    .select()
    .from(books)
    .where(and(eq(books.id, id), visibleTo(books.id, viewerId)))
    .limit(1);
  return rows[0] ?? null;
}

/** `shared` also gives the community books among them, which Foxing holds no text for. */
export async function getBooksByIds(db: Db, ids: string[], shared = false): Promise<BookCard[]> {
  if (ids.length === 0) return [];
  const held = eq(books.sourceType, "catalog");
  // A reading list can hold more books than one D1 statement may bind, so the ids go as one JSON parameter.
  const rows = await db
    .select(CARD_COLUMNS)
    .from(books)
    .where(and(inList(books.id, ids), shared ? or(held, eq(books.source, "community")) : held));
  const byId = new Map(rows.map((r) => [r.id, toCard(r)]));
  return ids.map((id) => byId.get(id)).filter((b): b is BookCard => !!b);
}

const byAuthor = (authorSlug: string) =>
  and(eq(books.authorSlug, authorSlug), eq(books.sourceType, "catalog"));

/** An author's catalog books, newest first: at most `limit`, so one author's page never reads the whole catalog. */
export async function listBooksByAuthorSlug(
  db: Db,
  authorSlug: string,
  limit = 200,
): Promise<BookCard[]> {
  const rows = await db
    .select(CARD_COLUMNS)
    .from(books)
    .where(byAuthor(authorSlug))
    .orderBy(desc(books.publicationYear), asc(books.title))
    .limit(limit);
  return rows.map(toCard);
}

/** How many catalog books an author has and the years they span, counted in the database, not from the listed page. */
export async function countBooksByAuthorSlug(db: Db, authorSlug: string) {
  const [row] = await db
    .select({
      bookCount: sql<number>`count(*)`,
      first: sql<number | null>`min(${books.publicationYear})`,
      last: sql<number | null>`max(${books.publicationYear})`,
    })
    .from(books)
    .where(byAuthor(authorSlug));
  return row;
}

/**
 * Other catalog books sharing the first genre: the ones after this book in the subject's index, wrapping once. Ids are random, so each
 * book gets its own handful, and the same one on every render: a stored page, its Markdown copy, and a crawler's copy then agree.
 */
export async function getRelatedBooks(db: Db, book: Book, limit = 6): Promise<BookCard[]> {
  const subject = toGenres(book.subjects)[0];
  if (!subject) return [];
  const found: Array<RelatedRow> = [];
  const take = async (withCover: boolean, forward: boolean) => {
    const want = limit - found.length;
    if (want <= 0) return;
    const rows = await db.all<RelatedRow>(sql`
      SELECT b.id, b.slug, b.title, b.author, b.author_slug AS authorSlug, b.cover_url AS coverUrl,
             b.publication_year AS publicationYear, b.year_label AS yearLabel, b.epub_url AS epubUrl
      FROM book_subjects bs
      JOIN books b ON b.id = bs.book_id
      WHERE bs.subject = ${subject}
        AND ${forward ? sql`bs.book_id > ${book.id}` : sql`bs.book_id < ${book.id}`}
        AND b.source_type = 'catalog'
        AND ${withCover ? sql`b.cover_url IS NOT NULL` : sql`b.cover_url IS NULL`}
      ORDER BY bs.book_id
      LIMIT ${want}
    `);
    found.push(...rows);
  };
  await take(true, true);
  await take(true, false);
  await take(false, true);
  await take(false, false);
  return found.map(toCard);
}

type RelatedRow = Parameters<typeof toCard>[0];

export async function getNextInSeries(db: Db, book: Book): Promise<BookCard | null> {
  if (!book.seriesName) return null;
  const rows = await db
    .select(CARD_COLUMNS)
    .from(books)
    .where(
      and(
        eq(books.seriesName, book.seriesName),
        eq(books.sourceType, "catalog"),
        ne(books.id, book.id),
        book.seriesOrder == null ? undefined : gt(books.seriesOrder, book.seriesOrder),
      ),
    )
    .orderBy(sql`${books.seriesOrder} ASC NULLS LAST`)
    .limit(1);
  return rows[0] ? toCard(rows[0]) : null;
}

export async function listStaffPicks(db: Db, limit = 10): Promise<BookCard[]> {
  const rows = await db
    .select(CARD_COLUMNS)
    .from(books)
    .where(and(eq(books.sourceType, "catalog"), eq(books.isStaffPick, true)))
    .orderBy(desc(books.updatedAt))
    .limit(limit);
  return rows.map(toCard);
}

export async function listNewest(db: Db, limit = 10): Promise<BookCard[]> {
  const rows = await db
    .select(CARD_COLUMNS)
    .from(books)
    .where(and(eq(books.sourceType, "catalog"), isNotNull(books.coverUrl)))
    .orderBy(desc(books.createdAt))
    .limit(limit);
  return rows.map(toCard);
}

export async function listTrending(db: Db, sinceMs: number, limit = 10): Promise<BookCard[]> {
  const rows = await db
    .select({ ...CARD_COLUMNS, n: sql<number>`COUNT(*)` })
    .from(userBooks)
    .innerJoin(books, eq(books.id, userBooks.bookId))
    .where(and(eq(books.sourceType, "catalog"), sql`${userBooks.createdAt} >= ${sinceMs}`))
    .groupBy(books.id)
    .orderBy(desc(sql`COUNT(*)`))
    .limit(limit);
  return rows.map(toCard);
}

/** Onboarding starters: award-winning catalog books with a cover, readable first, in a stable order. */
export async function listStarterBooks(db: Db, limit = 6): Promise<BookCard[]> {
  const rows = await db.all<RelatedRow>(sql`
    SELECT b.id, b.slug, b.title, b.author, b.author_slug AS authorSlug, b.cover_url AS coverUrl,
           b.publication_year AS publicationYear, b.year_label AS yearLabel, b.epub_url AS epubUrl
    FROM books b
    JOIN book_awards ba ON ba.book_id = b.id
    WHERE b.source_type = 'catalog' AND b.cover_url IS NOT NULL
    GROUP BY b.id
    ORDER BY (b.epub_url IS NOT NULL) DESC, COUNT(ba.id) DESC, b.title ASC
    LIMIT ${limit}
  `);
  return rows.map(toCard);
}

/** Catalog books missing any of the given cached-generator actions: among `only` when given, and never one in `skip`. Action names are passed in to keep this repo decoupled from the companion registry. */
export async function findBooksNeedingCache(
  db: Db,
  actionNames: readonly string[],
  { limit, only, skip = [] }: { limit: number; only?: string[]; skip?: string[] },
): Promise<Book[]> {
  const rows = await db
    .select()
    .from(books)
    .where(
      and(
        eq(books.sourceType, "catalog"),
        sql`(
          SELECT COUNT(*) FROM book_ai_cache
          WHERE book_ai_cache.book_id = ${books.id} AND ${inList(sql`book_ai_cache.action`, actionNames)}
        ) < ${actionNames.length}`,
        only && inList(books.id, only),
        notInList(books.id, skip),
      ),
    )
    // Any of them, so a book whose generation keeps failing does not hold up the ones behind it.
    .orderBy(sql`random()`)
    .limit(limit);
  return rows;
}

// Pool: catalog, readable, with a cover. The caller excludes owned books in memory; subjects/rating/staff-pick ride along so the ranker needs no second fetch.

export interface RecCandidate {
  id: string;
  slug: string;
  title: string;
  author: string;
  authorSlug: string | null;
  coverUrl: string | null;
  publicationYear: number | null;
  yearLabel: string | null;
  subjects: string[] | null;
  weightedRating: number | null;
  ratingCount: number;
  isStaffPick: boolean;
}

const REC_COLUMNS = {
  ...LISTED_COLUMNS,
  subjects: books.subjects,
  weightedRating: books.weightedRating,
  ratingCount: books.ratingCount,
  isStaffPick: books.isStaffPick,
} as const;

const readableCatalog = and(
  eq(books.sourceType, "catalog"),
  isNotNull(books.epubUrl),
  isNotNull(books.coverUrl),
);

export function listRecCandidatesByRating(db: Db, limit = 400): Promise<RecCandidate[]> {
  return db
    .select(REC_COLUMNS)
    .from(books)
    .where(readableCatalog)
    .orderBy(
      sql`${books.weightedRating} DESC NULLS LAST`,
      desc(books.ratingCount),
      asc(books.title),
    )
    .limit(limit);
}

export function listRecCandidatesByAuthors(
  db: Db,
  authors: string[],
  limit = 150,
): Promise<RecCandidate[]> {
  const list = authors
    .map((a) => a.toLowerCase())
    .filter(Boolean)
    .slice(0, 40);
  if (list.length === 0) return Promise.resolve([]);
  return db
    .select(REC_COLUMNS)
    .from(books)
    .where(and(readableCatalog, inList(sql`lower(${books.author})`, list)))
    .orderBy(sql`${books.weightedRating} DESC NULLS LAST`, asc(books.title))
    .limit(limit);
}

export function listRecCandidatesBySubjects(
  db: Db,
  subjects: string[],
  limit = 200,
): Promise<RecCandidate[]> {
  const list = [...new Set(subjects.map((s) => s.toLowerCase()).filter(Boolean))].slice(0, 40);
  if (list.length === 0) return Promise.resolve([]);
  return db
    .select(REC_COLUMNS)
    .from(books)
    .where(
      and(
        readableCatalog,
        sql`EXISTS (SELECT 1 FROM book_subjects bs WHERE bs.book_id = ${books.id} AND ${inList(sql`lower(bs.subject)`, list)})`,
      ),
    )
    .orderBy(
      sql`${books.weightedRating} DESC NULLS LAST`,
      desc(books.ratingCount),
      asc(books.title),
    )
    .limit(limit);
}

export async function listAwardWinnerIds(db: Db, bookIds: string[]): Promise<string[]> {
  if (bookIds.length === 0) return [];
  const rows = await db
    .selectDistinct({ bookId: bookAwards.bookId })
    .from(bookAwards)
    .where(inList(bookAwards.bookId, bookIds));
  return rows.map((r) => r.bookId);
}

export async function listSitemapAuthors(
  db: Db,
): Promise<Array<{ slug: string; updatedAt: Date }>> {
  const rows = await db.all<{ author_slug: string; updated_at: number }>(sql`
    SELECT author_slug, MAX(updated_at) AS updated_at FROM books
    WHERE source_type = 'catalog' AND author_slug IS NOT NULL AND author_slug != ''
    GROUP BY author_slug
    ORDER BY author_slug
  `);
  return rows.map((r) => ({ slug: r.author_slug, updatedAt: new Date(Number(r.updated_at)) }));
}

export async function listSitemapBooks(
  db: Db,
): Promise<Array<{ slug: string; updatedAt: Date; coverUrl: string | null }>> {
  const rows = await db
    .select({ slug: books.slug, updatedAt: books.updatedAt, coverUrl: books.coverUrl })
    .from(books)
    .where(eq(books.sourceType, "catalog"))
    .orderBy(asc(books.slug));
  return rows.map((r) => ({ ...r, updatedAt: r.updatedAt ?? new Date(0) }));
}
