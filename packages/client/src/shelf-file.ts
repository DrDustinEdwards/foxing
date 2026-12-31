// A reader's Goodreads or StoryGraph export, read into rows and sent to POST /library/import a few books at a time. Nothing here needs
// React, so the web's import page loads it only once a file is chosen, and the phone can call the same functions.
import { parseCsv } from "@dustinedwards/site-runtime/csv";
import {
  type BookFormat,
  IMPORT_LIMIT,
  type ImportShelfResult,
  type ImportShelfRow,
  type ShelfStatus,
} from "@foxing/types";
import { type ApiClient, writeErrorMessage } from "./http";

/** As many books as one request carries; the server refuses more. */
const BATCH = 25;

const STATUS: Record<string, ShelfStatus> = {
  read: "finished",
  finished: "finished",
  completed: "finished",
  "currently-reading": "reading",
  "currently reading": "reading",
  reading: "reading",
  "did-not-finish": "abandoned",
  "did not finish": "abandoned",
  dnf: "abandoned",
  abandoned: "abandoned",
  paused: "paused",
};

/** How the reader has the book, from Goodreads' "Binding" or StoryGraph's "Format"; a kind that is none of the three is left unsaid. */
function formatOf(binding: string): BookFormat | undefined {
  const kind = binding.toLowerCase();
  if (kind.startsWith("audi")) return "audiobook";
  if (kind === "ebook" || kind === "kindle edition") return "ebook";
  return /paperback|hardcover/.test(kind) ? "print" : undefined;
}

/** The first author, given name first. Goodreads may write "Austen, Jane"; StoryGraph lists every author between commas. */
function firstAuthor(raw: string, commaSeparates: boolean): string {
  const first = raw.split(commaSeparates ? /\s*[,&;]\s*/ : /\s*[&;]\s*/)[0]?.trim() ?? "";
  const [last, rest] = first.split(",").map((s) => s.trim());
  return last && rest ? `${rest} ${last}` : first;
}

/** Noon where the reader is on the day the file names (the first of the month when it names no day), so it is that day, and that year, wherever they count it from; never ahead of now. */
function dayOf(date: string): number | undefined {
  const [y, m = 1, d = 1] = date.split(/[-/T ]/).map(Number);
  const at = new Date(y, m - 1, d, 12).getTime();
  return at > 0 ? Math.min(at, Date.now()) : undefined;
}

/** The books in the file, or null when it is not a Goodreads or StoryGraph export. Which of the two is told from its column names. */
export function readShelfFile(text: string): ImportShelfRow[] | null {
  const [header, ...lines] = parseCsv(text);
  const names = (header ?? []).map((h) => h.trim().toLowerCase());
  const col = (...options: string[]) =>
    options.map((o) => names.indexOf(o)).find((i) => i >= 0) ?? -1;
  const title = col("title");
  const shelf = col("exclusive shelf", "read status");
  if (title < 0 || shelf < 0) return null;
  const author = col("author", "authors");
  const storyGraph = names[author] === "authors";
  const isbn13 = col("isbn13", "isbn/uid");
  const isbn10 = col("isbn");
  const pages = col("number of pages");
  const binding = col("binding", "format");
  const date = col("date read", "last date read");
  const stars = col("my rating", "star rating");
  const review = col("my review", "review");
  const cell = (cols: string[], i: number) => (i >= 0 ? (cols[i] ?? "").trim() : "");

  return lines
    .filter((cols) => cell(cols, title))
    .map((cols) => {
      const status = STATUS[cell(cols, shelf).toLowerCase()] ?? "want";
      // Goodreads writes an ISBN as ="9780141439518" so a spreadsheet keeps it whole, and ="" for the one a book lacks.
      const bare = (i: number) =>
        cell(cols, i)
          .replace(/[="\s-]/g, "")
          .toUpperCase();
      const isbn = bare(isbn13) || bare(isbn10);
      const pageCount = Number(cell(cols, pages));
      const format = formatOf(cell(cols, binding));
      const half = Math.round(Number(cell(cols, stars)) * 2);
      const words = cell(cols, review);
      return {
        title: cell(cols, title).slice(0, 300),
        author: firstAuthor(cell(cols, author), storyGraph).slice(0, 200),
        // StoryGraph's column holds its own number for a book with no ISBN.
        ...(/^(\d{9}[\dX]|\d{13})$/.test(isbn) ? { isbn } : {}),
        ...(Number.isInteger(pageCount) && pageCount > 0 && pageCount <= 20_000
          ? { pageCount }
          : {}),
        ...(format ? { format } : {}),
        status,
        ...(status === "finished" ? { finishedAt: dayOf(cell(cols, date)) } : {}),
        ...(half >= 1 && half <= 10 ? { ratingHalf: half } : {}),
        ...(words ? { review: words.slice(0, 20000) } : {}),
      };
    });
}

const NO_SHELF_RESULT: ImportShelfResult = {
  done: 0,
  matched: 0,
  found: 0,
  kept: 0,
  already: 0,
  skipped: 0,
  full: 0,
  club: 0,
};

/** One plain sentence per outcome that happened. */
export function shelfImportWords(r: ImportShelfResult): string[] {
  const books = (n: number) => (n === 1 ? "1 book" : `${n} books`);
  return [
    r.matched ? `${books(r.matched)} added that you can read on Foxing.` : "",
    r.found
      ? `${books(r.found)} added with their details, and their covers where Open Library has one.`
      : "",
    r.kept
      ? `${books(r.kept)} Foxing could not find, kept on your shelves by title and author.`
      : "",
    r.already ? `${books(r.already)} already on your shelves, left as they were.` : "",
    r.skipped ? `${books(r.skipped)} not taken.` : "",
    r.full
      ? `${books(r.full)} left out: you have imported ${IMPORT_LIMIT.toLocaleString("en-US")} books Foxing does not carry, the most one reader can.`
      : "",
    r.club ? `${books(r.club)} you want to read sent to your club's want list.` : "",
  ].filter(Boolean);
}

/**
 * Sends a file's books a few at a time and keeps count. A file can be sent again: a book already on the shelf is left as it is, so a
 * run that stopped part way (`error` says why) is finished by choosing the file once more. With `clubId`, the books the reader wants
 * to read also go on that club's want list. `stillTheirs` is asked before each send, and stops the run once it says no: the rest
 * of one reader's file is never sent into the next reader's account.
 */
export async function sendShelf(
  api: Pick<ApiClient, "post">,
  rows: ImportShelfRow[],
  onProgress?: (done: number, total: number) => void,
  clubId?: string,
  stillTheirs: () => boolean = () => true,
): Promise<{ result: ImportShelfResult; error: string | null }> {
  const result = { ...NO_SHELF_RESULT };
  onProgress?.(0, rows.length);
  try {
    // The server takes the rows in order and says how many: it stops early at a book it has no lookup left for.
    for (let at = 0; at < rows.length;) {
      if (!stillTheirs()) return { result, error: "You signed out, so the import stopped." };
      const part = await api.post<ImportShelfResult>("/library/import", {
        rows: rows.slice(at, at + BATCH),
        clubId,
      });
      for (const k of Object.keys(result) as (keyof ImportShelfResult)[]) result[k] += part[k];
      at += part.done;
      onProgress?.(at, rows.length);
    }
  } catch (err) {
    return { result, error: writeErrorMessage(err) };
  }
  return { result, error: null };
}
