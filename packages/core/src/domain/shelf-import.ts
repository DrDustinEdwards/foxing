// A reader's shelves from a Goodreads or StoryGraph file. A book Foxing has goes on the shelf as that book. One it does not have is
// looked up on Open Library by its ISBN and becomes the book every reader shares, so it arrives with its cover. One with no ISBN, or
// that Open Library does not know, is kept as a book of the reader's own with a title and an author and nothing to read (source
// 'import'), so the record is whole. Nothing the file says is written on a shared book. Nothing here is announced to friends: a few
// hundred "finished" posts at once is not news.
import { and, eq, notExists, sql } from "drizzle-orm";
import { IMPORT_LIMIT, type ImportShelfResult, type ImportShelfRow } from "@foxing/types";
import type { Db } from "../db";
import { shared } from "../repositories/catalog/community";
import { searchCatalog } from "../repositories/catalog/search";
import { createEntry } from "../repositories/diary";
import { getUserBook, statusTimestamp } from "../repositories/library";
import { recordReadThrough } from "../repositories/read-throughs";
import { books, clubs, userBooks } from "../schema";
import { addWanted } from "./club-shelf";
import { shareIsbn } from "./elsewhere";
import { DomainError } from "./errors";
import { norm } from "./book-match";
import { type Isbn, readIsbn } from "./isbn";
import { bookSlug } from "./text";
import { isAllowed } from "./word-filter";

/**
 * The books one request may look up on Open Library. Each takes about 7 requests out (the search, the description, the series,
 * and the cover by way of its redirects), and a Worker on the free plan may make 50 for one request, 10,000 on the paid one
 * (developers.cloudflare.com/workers/platform/limits).
 */
const LOOKUPS = 5;
/**
 * Open Library asks an app for no more than 3 requests a second (openlibrary.org/developers/api). A book looked up is 2 there, so
 * each is given a second, and a file of hundreds takes minutes.
 */
const LOOKUP_MS = 1000;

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

/** A title without the series Goodreads writes after it, and that series: "Dune (Dune, #1)" is Dune, the first book of Dune. */
function titled(raw: string) {
  const [, title, name, order] =
    raw.match(/^(.*?)\s*\(([^)]*?),?\s*#(\d+(?:\.\d+)?)[^)]*\)\s*$/) ?? [];
  const seriesName = name?.trim();
  if (!title) return { title: raw };
  return seriesName ? { title, seriesName, seriesOrder: Number(order) } : { title };
}

/** The author's last name, and the title as it is matched. */
const named = (row: ImportShelfRow) => ({
  title: norm(titled(row.title).title),
  surname: norm(row.author).split(" ").pop() ?? "",
});

/** The shared book for a row, if Foxing has one: the one with its ISBN, else one whose title begins the same with the author's surname in it. */
async function sharedBook(db: Db, row: ImportShelfRow, isbn: Isbn | null) {
  const [same] = isbn
    ? await db
        .select({ id: books.id, epubUrl: books.epubUrl })
        .from(books)
        .where(and(eq(books.isbn13, isbn.isbn13), shared))
        .limit(1)
    : [];
  if (same) return { id: same.id, readable: !!same.epubUrl };
  const { title, surname } = named(row);
  // A title of punctuation alone would match any book by that surname.
  if (!title) return null;
  const found = await searchCatalog(db, `${title} ${surname}`.trim(), {
    pageSize: 5,
    shared: true,
  });
  const theirs = found.books.filter((b) => !surname || norm(b.author).split(" ").includes(surname));
  // Foxing's copy may carry a subtitle; a word that only begins the same is another book.
  return (
    theirs.find((b) => norm(b.title) === title) ??
    theirs.find((b) => /[:;(,]/.test(b.title) && norm(b.title.split(/[:;(,]/)[0]) === title) ??
    null
  );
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

/**
 * With `clubId`, a club the reader is in, the books they want to read also go on that club's want list. The rows are taken in order,
 * and the answer's `done` says how many: the request stops at the row that would be one lookup too many, for the next to begin at.
 */
export async function importShelf(
  db: Db,
  env: { COVERS?: R2Bucket },
  userId: string,
  rows: ImportShelfRow[],
  clubId?: string,
  limit = IMPORT_LIMIT,
  lookupMs = LOOKUP_MS,
): Promise<ImportShelfResult> {
  const result: ImportShelfResult = {
    done: 0,
    matched: 0,
    found: 0,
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
  let lookups = 0;
  // A book kept before the series was taken out of its title still has it there.
  const own = new Map(mine.map((b) => [key(titled(b.title).title, b.author), b.id]));

  for (const row of rows) {
    const isbn = readIsbn(row.isbn);
    const author = row.author || "Unknown";
    // The series a file names is kept on the reader's own book alone, never on one others share.
    const entry = titled(row.title);
    let book = await sharedBook(db, row, isbn);
    let bookId = book?.id ?? own.get(key(entry.title, author)) ?? null;
    // The reader's own book from an earlier run is found above, so a file sent again asks Open Library nothing twice.
    if (!bookId && isbn) {
      if (lookups === LOOKUPS) break;
      lookups++;
      const asked = Date.now();
      const { title, surname } = named(row);
      // An ISBN mistyped in the file, or misfiled at Open Library, names another book: the title or the surname must agree.
      const made = await shareIsbn(
        db,
        env,
        isbn,
        (work) => norm(work.title) === title || norm(work.author).split(" ").includes(surname),
      );
      book = made && { id: made.id, readable: false };
      bookId = made?.id ?? null;
      const left = lookupMs - (Date.now() - asked);
      if (left > 0) await new Promise((next) => setTimeout(next, left));
    }
    result.done++;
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
          ...entry,
          author,
          slug: bookSlug("i"),
          ...isbn,
          source: "import",
          sourceType: "community",
          language: "en",
          addedBy: userId,
        })
        .returning({ id: books.id });
      kept++;
      bookId = made.id;
      own.set(key(entry.title, author), bookId);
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
      // The reader's own copy, on their own row: its length is never written on a book others share.
      pageCountOverride: row.pageCount,
      format: row.format,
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
    if (book?.readable) result.matched++;
    else if (book) result.found++;
    else result.kept++;
  }
  return result;
}
