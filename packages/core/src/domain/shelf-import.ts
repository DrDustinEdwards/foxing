// A reader's shelves from a Goodreads or StoryGraph file. A book Foxing has goes on the shelf as that book. One it does not carry is
// kept as a book of the reader's own with a title and an author and nothing to read (source 'import'), so the record is whole. Nothing
// here is announced to friends: a few hundred "finished" posts at once is not news.
import { and, eq, notExists, sql } from "drizzle-orm";
import { IMPORT_LIMIT, type ImportShelfResult, type ImportShelfRow } from "@foxing/types";
import type { Db } from "../db";
import { searchCatalog } from "../repositories/catalog/search";
import { createEntry } from "../repositories/diary";
import { getUserBook, statusTimestamp } from "../repositories/library";
import { recordReadThrough } from "../repositories/read-throughs";
import { books, clubs, userBooks } from "../schema";
import { addWanted } from "./club-shelf";
import { DomainError } from "./errors";
import { bookSlug, normalizeText } from "./text";
import { isAllowed } from "./word-filter";

/** Words with their accents folded and a space for each run of punctuation, in any script. */
const norm = (s: string) => normalizeText(s.replace(/[^\p{L}\p{M}\p{N}]+/gu, " "));

/** A title or author of punctuation alone is its own words, so two of them are never one book. */
const key = (title: string, author: string) =>
  `${norm(title) || title.trim()}|${norm(author) || author.trim()}`;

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
  // A title of punctuation alone would match any book by that surname.
  if (!title) return null;
  const surname = norm(row.author).split(" ").pop() ?? "";
  const found = await searchCatalog(db, `${title} ${surname}`.trim(), { pageSize: 5 });
  const theirs = found.books.filter((b) => !surname || norm(b.author).split(" ").includes(surname));
  // Foxing's copy may carry a subtitle; a word that only begins the same is another book.
  const hit =
    theirs.find((b) => norm(b.title) === title) ??
    theirs.find((b) => /[:;(,]/.test(b.title) && norm(b.title.split(/[:;(,]/)[0]) === title);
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
  limit = IMPORT_LIMIT,
): Promise<ImportShelfResult> {
  const result: ImportShelfResult = {
    matched: 0,
    kept: 0,
    already: 0,
    skipped: 0,
    full: 0,
    club: 0,
  };
  const mine = await db
    .select({ id: books.id, title: books.title, author: books.author })
    .from(books)
    .where(and(eq(books.addedBy, userId), eq(books.source, "import")));
  let kept = mine.length;
  const own = new Map(mine.map((b) => [key(b.title, b.author), b.id]));

  for (const row of rows) {
    let bookId = await catalogBook(db, row);
    const carried = !!bookId;
    const author = row.author || "Unknown";
    bookId ??= own.get(key(row.title, author)) ?? null;
    if (!bookId) {
      if (!isAllowed(row.title) || !isAllowed(row.author)) {
        result.skipped++;
        continue;
      }
      if (kept >= limit) {
        result.full++;
        continue;
      }
      const [made] = await db
        .insert(books)
        .values({
          title: row.title,
          author,
          slug: bookSlug("i"),
          isbn13: row.isbn13 ?? null,
          source: "import",
          sourceType: "community",
          language: "en",
          addedBy: userId,
        })
        .returning({ id: books.id });
      kept++;
      bookId = made.id;
      own.set(key(row.title, author), bookId);
    }
    if (clubId && row.status === "want")
      result.club += await sendToClub(db, userId, clubId, bookId);
    if (await getUserBook(db, userId, bookId)) {
      result.already++;
      continue;
    }

    const { status } = row;
    const when = row.finishedAt ? new Date(row.finishedAt) : new Date();
    // A finished book with no date in the file keeps none, so it counts toward no goal and no year.
    const dated = status !== "finished" || !!row.finishedAt;
    const begun = dated && (status === "reading" || status === "finished");
    await db.insert(userBooks).values({
      userId,
      bookId,
      status,
      progressPct: status === "finished" ? 100 : 0,
      startedAt: begun ? when : null,
      ...(dated && statusTimestamp(status, when)),
    });
    if (begun) await recordReadThrough(db, userId, bookId, status, when);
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
