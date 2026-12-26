// Books Foxing does not carry, found on Open Library: a search lists them, and a reader shelves one by its work key. Open Library
// is asked on a reader's own action only, and each answer is kept, as its rules for apps ask (openlibrary.org/developers/api).
import type { ElsewhereBook } from "@foxing/types";
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../db";
import type { UserBookStatus } from "../enums";
import type { EventActor } from "../events";
import { communityBook, inCatalog } from "../repositories/catalog";
import { books, userBooks } from "../schema";
import { getJson, openLibraryCover, storeCover } from "./covers";
import { DomainError, domainErrors } from "./errors";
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
  const q = query.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 100);
  if (q.length < 2) return [];
  // Kept in the zone's cache, which has no daily count of writes for a stranger's searches to use up.
  const kept = new Request(`https://foxing.app/kept/elsewhere?q=${encodeURIComponent(q)}`);
  let found = ((await (await cache?.match(kept))?.json()) ?? null) as ElsewhereBook[] | null;
  if (!found) {
    found = await works(q, ASKED);
    if (!found) return null;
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
  const listed = [...once.values()];
  const held = await inCatalog(db, listed);
  return listed.filter((_, i) => !held[i]).slice(0, SHOWN);
}

/**
 * Puts a work from Open Library on the reader's shelf as the community book every reader shares, made now if Foxing has none.
 * The title, author, and cover are Open Library's own, read again here: nothing a reader's browser says about a book is kept.
 */
export async function shelveElsewhere(
  db: Db,
  env: { COVERS?: R2Bucket },
  actor: EventActor,
  key: string,
  status: UserBookStatus,
): Promise<{ slug: string }> {
  const found = await works(`key:/works/${key}`, 1);
  if (!found)
    throw new DomainError("lookup_failed", "Could not look that book up. Try again soon.", 503);
  const work = found.find((w) => w.key === key);
  if (!work) throw domainErrors.notFound("Book not found.");
  assertAllowed(work.title, work.author);
  const book = await communityBook(db, {
    title: work.title,
    author: work.author,
    openLibraryKey: key,
    publicationYear: work.year,
    pageCount: work.pageCount,
  });
  // A book made before Foxing asked for page counts, or by a curator's pick, has none yet.
  if (!book.pageCount && work.pageCount)
    await db
      .update(books)
      .set({ pageCount: work.pageCount })
      .where(and(eq(books.id, book.id), isNull(books.pageCount)));
  // Open Library's own cover for the work, or none: the book's page then draws its title.
  if (!book.coverUrl && env.COVERS && work.coverId) {
    const coverUrl = await storeCover(env.COVERS, book.slug, [openLibraryCover(work.coverId, "L")]);
    if (coverUrl)
      await db
        .update(books)
        .set({ coverUrl })
        .where(and(eq(books.id, book.id), isNull(books.coverUrl)));
  }
  if (!book.description) {
    // The search answers no description; the work's own page does, as plain text or as a typed value.
    const about = await getJson<{ description?: string | { value?: string } }>(
      `https://openlibrary.org/works/${key}.json`,
      SEARCH_MS,
    );
    const text =
      typeof about?.description === "string" ? about.description : about?.description?.value;
    const description = text?.trim().slice(0, ABOUT_MAX);
    if (description && isAllowed(description))
      await db
        .update(books)
        .set({ description })
        .where(and(eq(books.id, book.id), isNull(books.description)));
  }
  // A book already on the reader's shelf keeps the status it has there.
  const [shelved] = await db
    .select({ id: userBooks.id })
    .from(userBooks)
    .where(and(eq(userBooks.userId, actor.userId), eq(userBooks.bookId, book.id)));
  if (!shelved) await changeBookStatus(db, actor, book.id, status);
  return { slug: book.slug };
}
