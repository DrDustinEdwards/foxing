// Books Foxing does not carry, found on Open Library: a search lists them, and a reader shelves one by its work key. Open Library
// is asked on a reader's own action only, and each answer is kept, as its rules for apps ask (openlibrary.org/developers/api).
import type { ElsewhereBook } from "@foxing/types";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db";
import type { UserBookStatus } from "../enums";
import type { EventActor } from "../events";
import { communityBook, inCatalog } from "../repositories/catalog";
import { books, userBooks } from "../schema";
import { matchBook, norm } from "./book-match";
import { getJson, openLibraryCover, storeCover } from "./covers";
import { DomainError, domainErrors } from "./errors";
import { type Isbn, readIsbn } from "./isbn";
import { changeBookStatus } from "./library";
import { assertAllowed, isAllowed } from "./word-filter";

type Doc = {
  key?: string;
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
  cover_i?: number;
  number_of_pages_median?: number;
};

/** A reader waits on this answer, so a slow one is given up on. */
const SEARCH_MS = 4000;
/** Open Library lists one book as several works; more are asked for than shown, so the list is still full without the repeats. */
const ASKED = 20;
const SHOWN = 8;
/** A search's answer is kept this long: a new book is on Open Library long before anyone looks for it here. */
const KEPT_S = 7 * 86_400;
/** A description longer than this is an essay; the page shows the start of it. */
const ABOUT_MAX = 2000;

/** Open Library's works for a query, the best match first: those with a title and an author. Null when it did not answer. */
async function works(query: string, limit: number): Promise<ElsewhereBook[] | null> {
  const found = await getJson<{ docs?: Doc[] }>(
    `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&fields=key,title,author_name,first_publish_year,cover_i,number_of_pages_median&limit=${limit}`,
    SEARCH_MS,
  );
  if (!found) return null;
  return (found.docs ?? []).flatMap((doc) => {
    const key = doc.key?.match(/^\/works\/(OL\d{1,12}W)$/)?.[1];
    const title = doc.title?.trim().slice(0, 300);
    const author = doc.author_name?.slice(0, 3).join(", ").slice(0, 200);
    if (!key || !title || !author) return [];
    const coverId = doc.cover_i && doc.cover_i > 0 ? doc.cover_i : null;
    // The middle page count of the work's editions: no one edition's, and near enough to any of them.
    const pages = doc.number_of_pages_median;
    const pageCount = pages && pages > 0 ? Math.round(pages) : null;
    return [{ key, title, author, year: doc.first_publish_year ?? null, coverId, pageCount }];
  });
}

/**
 * Books for a search that Foxing's own results do not show, each title and author once. Null when Open Library did not answer.
 * A book a reader has already added is left out too: Foxing's own search shows it from then on.
 */
export async function findElsewhere(
  db: Db,
  cache: Cache | undefined,
  query: string,
): Promise<ElsewhereBook[] | null> {
  // An ISBN is asked for as Open Library files it, so one answer is kept however the reader spaced it.
  const isbn = readIsbn(query);
  const q = isbn
    ? `isbn:${isbn.isbn13}`
    : query.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 100);
  if (q.length < 2) return [];
  // Kept in the zone's cache, which has no daily count of writes for a stranger's searches to use up.
  const kept = new Request(`https://foxing.app/kept/elsewhere?q=${encodeURIComponent(q)}`);
  let found = ((await (await cache?.match(kept))?.json()) ?? null) as ElsewhereBook[] | null;
  if (!found) {
    const answer = await works(q, ASKED);
    if (!answer) return null;
    found = isbn ? answer.map((book) => ({ ...book, isbn13: isbn.isbn13 })) : answer;
    await cache?.put(
      kept,
      Response.json(found, { headers: { "Cache-Control": `max-age=${KEPT_S}` } }),
    );
  }
  const once = new Map<string, ElsewhereBook>();
  for (const book of found) {
    if (!isAllowed(book.title) || !isAllowed(book.author)) continue;
    const same = `${book.title}|${book.author}`.toLowerCase();
    // Of two works for one book, the one with a cover is shown.
    const had = once.get(same);
    if (!had || (!had.coverId && book.coverId)) once.set(same, book);
  }
  // Open Library answers loosely, with study guides and books that share one word. Once any book has every word of the search in
  // its title or author, only those are listed: the rest are what is left when Foxing already holds the book looked for.
  const words = isbn ? [] : norm(q).split(" ").filter(Boolean);
  const exact = [...once.values()].filter((book) => {
    const said = new Set(norm(`${book.title} ${book.author}`).split(" "));
    return words.every((word) => said.has(word));
  });
  const listed = exact.length > 0 ? exact : [...once.values()];
  const held = await inCatalog(db, listed);
  return listed
    .flatMap((book, i) => {
      const ours = held[i];
      if (!ours) return [book];
      // Foxing's own search finds its book by the words, and by the ISBN its row has. An ISBN of another edition finds nothing
      // there, so the book is listed here with its address on Foxing.
      return isbn && ours.isbn13 !== isbn.isbn13 ? [{ ...book, slug: ours.slug }] : [];
    })
    .slice(0, SHOWN);
}

/** How many pages a book has by Open Library, for one Foxing holds without them. Null when it did not say. */
export async function pagesOf(book: { title: string; author: string }): Promise<number | null> {
  const [title] = book.title.split(/[:;(]/);
  const found = await works(`${title} ${book.author}`, ASKED);
  return (
    matchBook(
      book,
      (found ?? []).filter((work) => work.pageCount),
    )?.pageCount ?? null
  );
}

/**
 * The series a work is part of and its place in it. Open Library files no series, so Wikidata is asked for the book it knows by
 * the work's Open Library key: one query to its query service, where its other API would take a search and then a read of the
 * book and of the series (wikidata.org/wiki/Wikidata:SPARQL_query_service). Null when it knows none or did not answer.
 */
async function seriesOf(key: string) {
  const query = `SELECT ?name ?n WHERE { ?book wdt:P648 "${key}"; p:P179 ?part. ?part ps:P179 ?series. ?series rdfs:label ?name. FILTER(lang(?name) = "en") OPTIONAL { ?part pq:P1545 ?n } } LIMIT 1`;
  const found = await getJson<{
    results?: { bindings?: { name?: { value?: string }; n?: { value?: string } }[] };
  }>(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`, SEARCH_MS);
  const [part] = found?.results?.bindings ?? [];
  const seriesName = part?.name?.value?.trim().slice(0, 200);
  if (!seriesName || !isAllowed(seriesName)) return null;
  // The place is written as text, and for some books as a word or not at all.
  const order = Number(part?.n?.value);
  return { seriesName, seriesOrder: order > 0 ? order : null };
}

/**
 * The book every reader shares for a work from Open Library, made now if Foxing has none, with what it lacked filled in: the cover,
 * the description, the series, the page count, and the ISBN it was found by. What the book already has is left as it is.
 */
async function shareWork(db: Db, env: { COVERS?: R2Bucket }, work: ElsewhereBook, isbn?: Isbn) {
  const book = await communityBook(db, {
    title: work.title,
    author: work.author,
    openLibraryKey: work.key,
    publicationYear: work.year,
    pageCount: work.pageCount,
    ...isbn,
  });
  const [coverUrl, about, series] = await Promise.all([
    // Open Library's own cover for the work, or none: the book's page then draws its title.
    !book.coverUrl && env.COVERS && work.coverId
      ? storeCover(env.COVERS, book.slug, [openLibraryCover(work.coverId, "L")])
      : null,
    // The search answers no description; the work's own page does, as plain text or as a typed value.
    book.description
      ? null
      : getJson<{ description?: string | { value?: string } }>(
          `https://openlibrary.org/works/${work.key}.json`,
          SEARCH_MS,
        ),
    book.seriesName ? null : seriesOf(work.key),
  ]);
  const text =
    typeof about?.description === "string" ? about.description : about?.description?.value;
  const description = text?.trim().slice(0, ABOUT_MAX);
  // A book made before Foxing asked for these, or by a curator's pick, lacks them; two readers adding at once keep the first answer.
  const lacked = Object.entries({
    coverUrl,
    description: description && isAllowed(description) ? description : null,
    pageCount: work.pageCount,
    ...series,
    ...isbn,
  }).flatMap(([name, value]) =>
    value ? [[name, sql`coalesce(${books[name as "coverUrl"]}, ${value})`]] : [],
  );
  if (lacked.length)
    await db.update(books).set(Object.fromEntries(lacked)).where(eq(books.id, book.id));
  return book;
}

/**
 * The shared book for an ISBN Foxing holds no book for, brought in from Open Library. Null when Open Library knows none or did not
 * answer, when the book it names is not one `fits` takes, and when its title or author is not allowed.
 */
export async function shareIsbn(
  db: Db,
  env: { COVERS?: R2Bucket },
  isbn: Isbn,
  fits: (work: ElsewhereBook) => boolean,
) {
  const [work] = (await works(`isbn:${isbn.isbn13}`, 1)) ?? [];
  if (!work || !fits(work) || !isAllowed(work.title) || !isAllowed(work.author)) return null;
  return shareWork(db, env, work, isbn);
}

/**
 * Puts a work from Open Library on the reader's shelf as the community book every reader shares. The title, author, and cover are
 * Open Library's own, read again here: nothing a reader's browser says about a book is kept, and an ISBN only when Open Library
 * files it under this work.
 */
export async function shelveElsewhere(
  db: Db,
  env: { COVERS?: R2Bucket },
  actor: EventActor,
  { key, status, isbn13 }: { key: string; status: UserBookStatus; isbn13?: string },
): Promise<{ slug: string }> {
  const isbn = readIsbn(isbn13) ?? undefined;
  // One ISBN can be filed under several works, so all of them are read and the reader's one is looked for.
  const found = await works(isbn ? `isbn:${isbn.isbn13}` : `key:/works/${key}`, isbn ? ASKED : 1);
  if (!found)
    throw new DomainError("lookup_failed", "Could not look that book up. Try again soon.", 503);
  const work = found.find((w) => w.key === key);
  if (!work) throw domainErrors.notFound("Book not found.");
  assertAllowed(work.title, work.author);
  const book = await shareWork(db, env, work, isbn);
  // A book already on the reader's shelf keeps the status it has there.
  const [shelved] = await db
    .select({ id: userBooks.id })
    .from(userBooks)
    .where(and(eq(userBooks.userId, actor.userId), eq(userBooks.bookId, book.id)));
  if (!shelved) await changeBookStatus(db, actor, book.id, status);
  return { slug: book.slug };
}
