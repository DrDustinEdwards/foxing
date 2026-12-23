// A listing: a book Foxing holds no text for, with a chapter list someone typed, so a read can follow a book each reader has their
// own copy of. The list belongs to whoever typed it; anyone else may use it as it is or copy it and edit the copy.
import { and, desc, eq, or, sql } from "drizzle-orm";
import type { BookChapters, BookRef, CreateListingInput, ListingItem } from "@foxing/types";
import { nanoid } from "nanoid";
import { insertChunks, type Db, likeContains } from "../db";
import { getProfileSummaries } from "../repositories/profiles";
import { bookChapters, books } from "../schema";
import { listChapters, toBookChapter } from "./chapters";
import { domainErrors } from "./errors";
import { bookSlug } from "./text";
import { assertAllowed } from "./word-filter";

const LISTING_PAGE = 20;
/** Listings one person may type or copy: enough for a busy leader, too few to flood the search. */
const LISTING_LIMIT = 200;

const isListing = eq(books.sourceType, "community");

// Written out: inside a one-table query Drizzle drops the table from a column's name, which would tie the inner query to itself.
const hasChapters = sql`EXISTS (SELECT 1 FROM book_chapters c WHERE c.book_id = books.id)`;

const bookRef = {
  id: books.id,
  slug: books.slug,
  title: books.title,
  author: books.author,
  coverUrl: books.coverUrl,
};

async function addListing(
  db: Db,
  userId: string,
  book: { title: string; author: string; isbn13?: string | null; coverUrl?: string | null },
  chapters: { title: string; isBody?: boolean }[],
): Promise<BookChapters & { book: BookRef }> {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)` })
    .from(books)
    .where(and(isListing, eq(books.source, "listing"), eq(books.addedBy, userId)));
  // Two at the same moment can pass this by one, which floods nothing.
  if (n >= LISTING_LIMIT) throw domainErrors.conflict(`You can keep ${LISTING_LIMIT} listings.`);
  assertAllowed(book.title, book.author, ...chapters.map((c) => c.title));
  const id = nanoid();
  const now = new Date();
  const rows = chapters.map((c, position) => ({
    bookId: id,
    position,
    title: c.title,
    isBody: c.isBody ?? true,
    createdAt: now,
    updatedAt: now,
  }));
  const listing = db
    .insert(books)
    .values({
      id,
      title: book.title,
      author: book.author,
      slug: bookSlug("l"),
      isbn13: book.isbn13 ?? null,
      coverUrl: book.coverUrl ?? null,
      source: "listing",
      sourceType: "community",
      language: "en",
      addedBy: userId,
    })
    .returning(bookRef);
  const [[made]] = await db.batch([
    listing,
    ...insertChunks(rows, (some) => db.insert(bookChapters).values(some)),
  ]);
  return {
    book: made,
    bookId: made.id,
    chapters: (await listChapters(db, made.id)).map(toBookChapter),
    drawTitles: false,
    canEdit: true,
  };
}

export function createListing(db: Db, userId: string, input: CreateListingInput) {
  return addListing(db, userId, input, input.chapters);
}

/** A copy of someone's listing that the copier owns and may edit; the original and the reads on it are untouched. */
export async function copyListing(db: Db, userId: string, listingId: string) {
  const [source] = await db
    .select()
    .from(books)
    .where(and(isListing, eq(books.id, listingId)));
  if (!source) throw domainErrors.notFound("Listing not found.");
  return addListing(db, userId, source, await listChapters(db, source.id));
}

/** Listings matching a title or author, for "Start a read". Newest first; an empty search lists the newest. */
export async function searchListings(db: Db, query: string): Promise<ListingItem[]> {
  const q = query.trim();
  const rows = await db
    .select({
      ...bookRef,
      addedBy: books.addedBy,
      chapterCount: sql<number>`(SELECT count(*) FROM book_chapters c WHERE c.book_id = books.id)`,
    })
    .from(books)
    .where(
      q
        ? and(
            isListing,
            hasChapters,
            or(likeContains(books.title, q), likeContains(books.author, q)),
          )
        : and(isListing, hasChapters),
    )
    .orderBy(desc(books.createdAt))
    .limit(LISTING_PAGE);
  const people = await getProfileSummaries(
    db,
    rows.flatMap((r) => (r.addedBy ? [r.addedBy] : [])),
  );
  return rows.map(({ addedBy, chapterCount, ...book }) => ({
    book,
    chapterCount,
    addedBy: (addedBy && people.get(addedBy)) || null,
  }));
}
