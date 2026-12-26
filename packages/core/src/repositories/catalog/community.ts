// Community books: books Foxing holds no text for that every reader shares, each with a public page. A curator's pick found on the
// web makes one, and so does a reader adding a book from Open Library's search (domain/elsewhere.ts).
import { slugify } from "@drdustinedwards/site-helpers/slug";
import { and, eq, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { Db } from "../../db";
import { bookSlug } from "../../domain/text";
import { books } from "../../schema";

const lastNameOf = (author: string) => author.split(",")[0].split(" ").pop() ?? "";

/** A book every reader shares: a classic or a community book, never one reader's import, listing, or upload. */
const shared = or(eq(books.sourceType, "catalog"), eq(books.source, "community"));

type NewBook = {
  title: string;
  author: string;
  openLibraryKey?: string;
  publicationYear?: number | null;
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
      .select({ id: books.id, slug: books.slug, coverUrl: books.coverUrl })
      .from(books)
      .where(
        or(
          sameWork,
          and(
            sql`${books.title} COLLATE NOCASE = ${book.title}`,
            sql`instr(lower(${books.author}), ${lastName.toLowerCase()}) > 0`,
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
      .returning({ id: books.id, slug: books.slug, coverUrl: books.coverUrl });
    if (made) return made;
  }
  throw new Error(`no address for the book ${slug}`);
}

/** Which of these books the catalog holds, by the same rule: the ones a search of Foxing already shows. */
export async function inCatalog(db: Db, asked: { title: string; author: string }[]) {
  if (asked.length === 0) return [];
  const titles = asked.map((b) => b.title);
  const held = await db
    .select({
      title: sql<string>`lower(${books.title})`,
      author: sql<string>`lower(${books.author})`,
    })
    .from(books)
    .where(and(eq(books.sourceType, "catalog"), sql`${books.title} COLLATE NOCASE IN ${titles}`));
  return asked.map((b) =>
    held.some(
      (h) =>
        h.title === b.title.toLowerCase() && h.author.includes(lastNameOf(b.author).toLowerCase()),
    ),
  );
}
