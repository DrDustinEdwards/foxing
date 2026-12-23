// A reader's shelves from a Goodreads or StoryGraph file. A book Foxing has goes on the shelf as that book. One it does not carry is
// kept as a book of the reader's own with a title and an author and nothing to read (source 'import'), so the record is whole. Nothing
// here is announced to friends: a few hundred "finished" posts at once is not news.
import { and, eq, notExists, sql } from "drizzle-orm";
import type { ImportShelfResult, ImportShelfRow } from "@foxing/types";
import { nanoid } from "nanoid";
import type { Db } from "../db";
import { searchCatalog } from "../repositories/catalog/search";
import { createEntry } from "../repositories/diary";
import { getUserBook, recordReadThrough, statusTimestamp } from "../repositories/library";
import { books, clubs, userBooks } from "../schema";
import { addWanted } from "./club-shelf";
import { DomainError } from "./errors";
import { isAllowed } from "./word-filter";

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const key = (title: string, author: string) => `${norm(title)}|${norm(author)}`;

/** The books a reader's imports made. A read someone started on one keeps it when the reader leaves. */
export const importsOf = (userId: string) =>
  and(
    eq(books.addedBy, userId),
    eq(books.source, "import"),
    notExists(sql`(SELECT 1 FROM ${clubs} WHERE ${clubs.currentBookId} = ${books.id})`),
  );

/** Foxing's own copy of the book, if it has one: the title begins the same and the author's surname is in it. */
async function catalogBook(db: Db, row: ImportShelfRow): Promise<string | null> {
  // Goodreads titles carry the series in brackets: "Dune (Dune, #1)".
  const title = norm(row.title.replace(/\s*\([^)]*#\d+[^)]*\)\s*$/, ""));
  // A title with no a-z0-9 (non-Latin, punctuation) would match any book by that surname.
  if (!title) return null;
  const surname = norm(row.author).split(" ").pop() ?? "";
  const found = await searchCatalog(db, `${title} ${surname}`.trim(), { pageSize: 5 });
  const hit = found.books.find(
    (b) => norm(b.title).startsWith(title) && (!surname || norm(b.author).includes(surname)),
  );
  return hit?.id ?? null;
}

/** Puts a book on the club's want list too. One already there, or a full list, is passed over. */
async function sendToClub(db: Db, userId: string, clubId: string, bookId: string) {
  try {
    await addWanted(db, { userId }, clubId, { bookId });
    return 1;
  } catch (err) {
    if (err instanceof DomainError && (err.code === "conflict" || err.code === "quota")) return 0;
    throw err;
  }
}

/** With `clubId`, a club the reader is in, the books they want to read also go on that club's want list. */
export async function importShelf(
  db: Db,
  userId: string,
  rows: ImportShelfRow[],
  clubId?: string,
): Promise<ImportShelfResult> {
  const result: ImportShelfResult = { matched: 0, kept: 0, already: 0, skipped: 0, club: 0 };
  const mine = await db
    .select({ id: books.id, title: books.title, author: books.author })
    .from(books)
    .where(and(eq(books.addedBy, userId), eq(books.source, "import")));
  const own = new Map(mine.map((b) => [key(b.title, b.author), b.id]));

  for (const row of rows) {
    let bookId = await catalogBook(db, row);
    const carried = !!bookId;
    bookId ??= own.get(key(row.title, row.author)) ?? null;
    if (!bookId) {
      if (!isAllowed(row.title) || !isAllowed(row.author)) {
        result.skipped++;
        continue;
      }
      const [made] = await db
        .insert(books)
        .values({
          title: row.title,
          author: row.author || "Unknown",
          slug: `i_${nanoid(14)
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "x")}`,
          isbn13: row.isbn13 ?? null,
          source: "import",
          sourceType: "community",
          language: "en",
          addedBy: userId,
        })
        .returning({ id: books.id });
      bookId = made.id;
      own.set(key(row.title, row.author), bookId);
    }
    if (clubId && row.status === "want")
      result.club += await sendToClub(db, userId, clubId, bookId);
    if (await getUserBook(db, userId, bookId)) {
      result.already++;
      continue;
    }

    const when = row.finishedAt ? new Date(row.finishedAt) : new Date();
    const begun = row.status === "reading" || row.status === "finished";
    await db.insert(userBooks).values({
      userId,
      bookId,
      status: row.status,
      progressPct: row.status === "finished" ? 100 : 0,
      startedAt: begun ? when : null,
      ...statusTimestamp(row.status, when),
    });
    if (row.status === "reading" || row.status === "finished")
      await recordReadThrough(db, userId, bookId, row.status, when);
    // The reader's own rating and review, private until they choose otherwise.
    if (row.ratingHalf || row.review?.trim()) {
      await createEntry(db, userId, {
        bookId,
        logDate: when.getTime(),
        ratingHalf: row.ratingHalf,
        review: row.review?.trim() || null,
        bookTitle: row.title,
      });
    }
    if (carried) result.matched++;
    else result.kept++;
  }
  return result;
}
