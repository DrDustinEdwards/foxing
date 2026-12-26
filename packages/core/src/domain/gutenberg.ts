// Project Gutenberg's classics beyond the catalog: the weekly read of its catalog feed into gutenberg_titles, and the one book a
// reader adds, fetched once into our own storage as their private upload. Both come from Project Gutenberg's own mirror
// (MIRRORS.ALL): gutenberg.org is for people, not programs. The EPUB is stored as it came, its license pages inside.
import type * as W from "@foxing/types";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db";
import { books } from "../schema";
import { domainErrors } from "./errors";
import { addUpload, uploadsOf } from "./uploads";

const MIRROR_ROOT = "https://gutenberg.pglaf.org";
const MIRROR = `${MIRROR_ROOT}/cache/epub`;
const HEADERS = { "User-Agent": "Foxing/1.0 (+https://foxing.app/about)" };
/** Titles in one insert, sent as one JSON value: far inside D1's 100 bound parameters and its 2 MB a value. */
const ROWS_AT_ONCE = 1000;

/** The rows of a CSV as its text arrives in pieces. A quoted field may hold commas, line breaks and doubled quotes. */
export async function* csvRows(pieces: AsyncIterable<string>): AsyncGenerator<string[]> {
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let quoteSeen = false; // a quote inside a quoted field: the next character says whether it ends the field or is a doubled quote
  for await (const piece of pieces) {
    for (let i = 0; i < piece.length; i++) {
      const ch = piece[i];
      if (quoted && !quoteSeen) {
        if (ch === '"') quoteSeen = true;
        else field += ch;
        continue;
      }
      if (quoteSeen) {
        quoteSeen = false;
        if (ch === '"') {
          field += ch;
          continue;
        }
        quoted = false;
      }
      if (ch === '"') quoted = true;
      else if (ch === "," || ch === "\n") {
        row.push(field);
        field = "";
        if (ch === ",") continue;
        yield row;
        row = [];
      } else if (ch !== "\r") field += ch;
    }
  }
  if (field || row.length) yield [...row, field];
}

/** The feed's "Norris, Frank, 1870-1902; Smith, Ann [Illustrator]" as a reader says it: "Frank Norris". Writers come before helpers. */
export function readingNames(authors: string): string {
  const people = authors.split("; ").filter(Boolean);
  const writers = people.filter((p) => !p.endsWith("]"));
  return (writers.length ? writers : people)
    .map((person) => {
      const [last, first] = person
        .replace(/ \[[^\]]*\]$/, "")
        .split(", ")
        .filter((part) => !/\d/.test(part)) // life dates
        .map((part) => part.replace(/ \([^)]*\)$/, "")); // "L. M. (Lucy Maud)"
      // A peer is listed under the title: "Orczy, Emmuska Orczy, Baroness".
      return !first || first.endsWith(last) ? (first ?? last ?? "") : `${first} ${last}`;
    })
    .join(", ");
}

/** Text that arrives in pieces, as its lines. */
async function* lines(pieces: AsyncIterable<string>): AsyncGenerator<string> {
  let rest = "";
  for await (const piece of pieces) {
    const parts = (rest + piece).split("\n");
    rest = parts.pop() ?? "";
    yield* parts;
  }
  if (rest) yield rest;
}

/**
 * The numbers still in copyright. Project Gutenberg carries a few hundred such books with their writers' leave, and the feed does
 * not say which: the mirror's index does, with a C after the number ("8086C"). Foxing offers public domain books only.
 */
async function copyrighted(fetchImpl: typeof fetch): Promise<number[]> {
  const res = await fetchImpl(`${MIRROR_ROOT}/GUTINDEX.ALL`, { headers: HEADERS });
  if (!res.ok || !res.body) throw new Error(`Project Gutenberg's index answered ${res.status}`);
  const held: number[] = [];
  for await (const line of lines(res.body.pipeThrough(new TextDecoderStream()))) {
    const marked = /\s(\d+)C\s*$/.exec(line);
    if (marked) held.push(Number(marked[1]));
  }
  return held;
}

/**
 * Reads the catalog feed and adds the English texts in the public domain numbered above the last one held. The feed is in number order, so a run cut
 * short is taken up by the next. The gzip is unpacked and read as a stream: the whole text is over 20 MB.
 */
export async function syncGutenbergTitles(
  db: Db,
  fetchImpl: typeof fetch,
): Promise<{ added: number }> {
  const [last] = await db.all<{ id: number }>(
    sql`SELECT rowid AS id FROM gutenberg_titles ORDER BY rowid DESC LIMIT 1`,
  );
  const held = await copyrighted(fetchImpl);
  const closed = new Set(held);
  // One the index has come to mark since it was added.
  await db.run(
    sql`DELETE FROM gutenberg_titles WHERE rowid IN (SELECT value FROM json_each(${JSON.stringify(held)}))`,
  );

  const res = await fetchImpl(`${MIRROR}/feeds/pg_catalog.csv.gz`, { headers: HEADERS });
  if (!res.ok || !res.body) throw new Error(`Project Gutenberg's catalog answered ${res.status}`);
  const text = res.body
    .pipeThrough(new DecompressionStream("gzip"))
    .pipeThrough(new TextDecoderStream());

  let added = 0;
  let rows: [number, string, string][] = [];
  const store = async () => {
    await db.run(
      sql`INSERT INTO gutenberg_titles(rowid, title, author)
          SELECT value ->> 0, value ->> 1, value ->> 2 FROM json_each(${JSON.stringify(rows)})`,
    );
    added += rows.length;
    rows = [];
  };
  for await (const [number, type, , title, language, authors] of csvRows(text)) {
    const id = Number(number); // the heading row is no number
    if (!(id > (last?.id ?? 0)) || type !== "Text" || language !== "en" || closed.has(id)) continue;
    rows.push([id, title.replace(/\s*[\r\n]+\s*/g, ": "), readingNames(authors ?? "")]);
    if (rows.length === ROWS_AT_ONCE) await store();
  }
  if (rows.length) await store();
  return { added };
}

/** One Project Gutenberg book as the reader's own private upload. Only a number the feed lists is fetched, and only from the mirror. */
export async function addClassic(
  db: Db,
  bucket: R2Bucket,
  userId: string,
  id: number,
  fetchImpl: typeof fetch,
): Promise<W.UploadItem> {
  const [listed] = Number.isSafeInteger(id)
    ? await db.all(sql`SELECT rowid FROM gutenberg_titles WHERE rowid = ${id}`)
    : [];
  if (!listed) throw domainErrors.notFound("Book not found.");
  const [held] = await db
    .select({ id: books.id })
    .from(books)
    .where(and(uploadsOf(userId), eq(books.gutenbergId, id)));
  if (held) throw domainErrors.conflict("That book is already in your library.");

  const res = await fetchImpl(`${MIRROR}/${id}/pg${id}-images-3.epub`, { headers: HEADERS });
  const size = Number(res.headers.get("Content-Length"));
  if (!res.ok || !res.body || !size) {
    await res.body?.cancel();
    throw domainErrors.notFound("Project Gutenberg has no EPUB of that book.");
  }
  try {
    return await addUpload(db, bucket, userId, { size, body: res.body }, id);
  } catch (err) {
    await res.body.cancel().catch(() => {});
    throw err;
  }
}
