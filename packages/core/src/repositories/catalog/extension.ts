// What the Chrome extension tags on a bookstore's page: every book Foxing has the text of, and every book a celebrity club picked or
// an award went to. One list for every reader, so the extension checks a page against it on the reader's own computer and Foxing
// never hears which pages they open.
import type { ExtensionBook } from "@foxing/types";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { Db } from "../../db";
import { cachedRead } from "../../kv-cache";
import {
  bookAwards,
  books,
  externalBookClubPicks as picks,
  externalBookClubs as clubs,
} from "../../schema";

const book = { slug: books.slug, title: books.title, author: books.author };

export function listExtensionBooks(db: Db): Promise<ExtensionBook[]> {
  // Changes when the catalog is loaded or an admin publishes a pick; the extension asks once a day.
  return cachedRead(db, "catalog:extension-books:v1", 3600, async () => {
    const [free, picked, awarded] = await Promise.all([
      db
        .select(book)
        .from(books)
        .where(and(eq(books.sourceType, "catalog"), isNotNull(books.epubUrl))),
      db
        .select({ ...book, mark: clubs.name })
        .from(picks)
        .innerJoin(clubs, and(eq(clubs.id, picks.clubId), eq(clubs.isActive, true)))
        .innerJoin(books, eq(books.id, picks.bookId))
        // A pick is mostly a book still in copyright, which Foxing lists without its text (a community book).
        .where(
          and(eq(picks.isPublished, true), inArray(books.sourceType, ["catalog", "community"])),
        ),
      db
        .select({ ...book, mark: bookAwards.awardName, year: bookAwards.year })
        .from(bookAwards)
        .innerJoin(books, eq(books.id, bookAwards.bookId))
        .where(
          and(
            eq(bookAwards.scope, "work"),
            eq(bookAwards.distinction, "winner"),
            eq(books.sourceType, "catalog"),
          ),
        ),
    ]);
    const all = new Map<string, ExtensionBook>();
    const entry = (b: { slug: string; title: string; author: string }) => {
      let found = all.get(b.slug);
      if (!found) all.set(b.slug, (found = { ...b, free: false, marks: [] }));
      return found;
    };
    for (const b of free) entry({ slug: b.slug, title: b.title, author: b.author }).free = true;
    for (const { mark, ...b } of picked) entry(b).marks.push(`${mark} pick`);
    for (const { mark, year, ...b } of awarded)
      entry(b).marks.push(year ? `${mark}, ${year}` : mark);
    return [...all.values()].sort((a, b) => a.slug.localeCompare(b.slug));
  });
}
