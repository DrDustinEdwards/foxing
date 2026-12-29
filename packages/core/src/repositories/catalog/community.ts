// Community books: books Foxing holds no text for that every reader shares, each with a public page. A curator's pick found on the
// web makes one, and so does a reader adding a book from Open Library's search (domain/elsewhere.ts).
import { slugify } from "@drdustinedwards/site-helpers/slug";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { Db } from "../../db";
import { bookSlug } from "../../domain/text";
import { books } from "../../schema";

/** The last word of the first author's name. */
const lastNameOf = (author: string) => author.split(",")[0].trim().split(/\s+/).pop() ?? "";

/** A book every reader shares: a classic or a community book, never one reader's import, listing, or upload. */
export const shared = or(eq(books.sourceType, "catalog"), eq(books.source, "community"));

/** What a caller needs of the book: where it is, and what it still lacks. */
const card = {
  id: books.id,
  slug: books.slug,
  coverUrl: books.coverUrl,
  description: books.description,
  pageCount: books.pageCount,
  seriesName: books.seriesName,
};

type NewBook = {
  title: string;
  author: string;
  openLibraryKey?: string;
  publicationYear?: number | null;
  pageCount?: number | null;
  isbn13?: string;
  isbn?: string | null;
};

/**
 * The shared book for a title and author, made when Foxing has none: the one with its Open Library work, else the one with the same
 * title and the author's last name. Two callers at once get the same book.
 */
export async function communityBook(db: Db, book: NewBook) {
  const lastName = lastNameOf(book.author);
  const sameWork = book.openLibraryKey ? eq(books.openLibraryKey, book.openLibraryKey) : undefined;
  const find = async () => {
    const [found] = await db
      .select(card)
      .from(books)
      .where(
        or(
          sameWork,
          and(
            sql`${books.title} COLLATE NOCASE = ${book.title}`,
            // With no name to go on, the whole author must match: instr finds an empty name in every author.
            lastName
              ? sql`instr(lower(${books.author}), ${lastName.toLowerCase()}) > 0`
              : sql`${books.author} COLLATE NOCASE = ${book.author}`,
            // A book that is another Open Library work is this one only under the same whole name: two poets named
            // Thomas each have a Collected Poems.
            book.openLibraryKey
              ? sql`(${books.openLibraryKey} IS NULL OR ${books.author} COLLATE NOCASE = ${book.author})`
              : undefined,
            shared,
          ),
        ),
      )
      .orderBy(sameWork ? sql`${sameWork} DESC` : books.id)
      .limit(1);
    return found;
  };
  // A title in another alphabet has no words for an address.
  const slug =
    [slugify(book.title, { max: 60 }), slugify(lastName)].filter(Boolean).join("-") ||
    bookSlug("l");
  // Another book may own the address: this one then gets its own.
  for (const address of [slug, `${slug}-${nanoid(8).toLowerCase()}`]) {
    const found = await find();
    if (found) return found;
    const [made] = await db
      .insert(books)
      .values({
        ...book,
        authorSlug: slugify(book.author),
        slug: address,
        source: "community",
        sourceType: "community",
        language: "en",
      })
      // The address is taken, or another reader added this work a moment ago.
      .onConflictDoNothing()
      .returning(card);
    if (made) return made;
  }
  // Another reader added this work between the last look and the last try.
  const found = await find();
  if (found) return found;
  throw new Error(`no address for the book ${slug}`);
}

/**
 * For each of these books, the shared book Foxing already holds for it by the same rule, or null: the ones a search of Foxing
 * already shows by their words.
 */
export async function inCatalog(db: Db, asked: { key?: string; title: string; author: string }[]) {
  if (asked.length === 0) return [];
  const titles = asked.map((b) => b.title);
  const keys = asked.flatMap((b) => b.key ?? []);
  const held = await db
    .select({
      slug: books.slug,
      isbn13: books.isbn13,
      key: books.openLibraryKey,
      title: sql<string>`lower(${books.title})`,
      author: sql<string>`lower(${books.author})`,
    })
    .from(books)
    .where(
      or(
        inArray(books.openLibraryKey, keys),
        and(shared, sql`${books.title} COLLATE NOCASE IN ${titles}`),
      ),
    );
  return asked.map(
    (b) =>
      held.find(
        (h) =>
          (b.key && h.key === b.key) ||
          (h.title === b.title.toLowerCase() &&
            h.author.includes((lastNameOf(b.author) || b.author).toLowerCase()) &&
            (!b.key || !h.key || h.author === b.author.toLowerCase())),
      ) ?? null,
  );
}
