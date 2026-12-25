import { readCappedBytes } from "@dustinedwards/site-runtime/body";
import { sha256Hex } from "@dustinedwards/site-runtime/encoding";
import { errorMessage, logEvent } from "@dustinedwards/site-runtime/log";
import { unescapeHtml } from "@dustinedwards/site-runtime/html";
import { adminRepo, createDb, type Db, postPhotos } from "@foxing/core";
import { COVER_ORIGIN } from "./origins";

const BN_CLUBS: Record<string, string> = {
  oprah: "oprahs-book-club",
  reese: "reeses-book-club",
  jenna: "read-with-jenna-book-club",
  gma: "good-morning-america-book-club",
  belletrist: "belletrist-book-club",
  service95: "service95-book-club",
  "barnes-noble": "barnes-noble-book-club",
  "good-housekeeping": "good-housekeeping-book-club",
  "jack-carr": "jack-carr-book-club",
  "late-show": "the-late-show-book-club",
  "library-science": "library-science-book-club",
  "natalie-portman": "natalie-portmans-book-club",
  "katie-couric": "katie-couric-book-club",
  "anthony-jeselnik": "jeselnik-book-club",
  "richard-judy": "richard-judy-book-club",
  audacious: "the-audacious-book-club",
  "sunnie-reads": "sunnie-reads-book-club",
  tearoom: "teatime-book-club",
};

const monthName = (month: number, year: number) =>
  new Date(Date.UTC(year, month - 1)).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
/** A cell's words, with a straight apostrophe as the catalog's titles have. */
const text = (s: string) =>
  unescapeHtml(s.replace(/<[^>]+>/g, " "))
    .replace(/\u2019/g, "'")
    .replace(/\s+/g, " ")
    .trim();
const authors = (cell: string) =>
  [...new Set(cell.split(/<[^>]+>/).map(text))].filter(Boolean).join(", ");

/** The month's pick, or null when the page does not list one yet. A page with no table has changed its layout, which throws. */
export function pickFromTable(html: string, month: number, year: number) {
  const table = html.match(/<table id="clublist"[\s\S]*?<\/table>/)?.[0];
  if (!table) throw new Error("the page has no table of picks");
  const name = monthName(month, year);
  const wanted = [`${name} ${year}`, `${name} '${String(year).slice(-2)}`];
  for (const row of table.matchAll(/<tr[\s\S]*?<\/tr>/g)) {
    const cells = [...row[0].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
    if (cells.length < 4 || !wanted.some((w) => text(cells[1]).startsWith(w))) continue;
    const author = authors(cells[2]);
    const title = text(cells[3]);
    return title && author ? { title, author } : null;
  }
  return null;
}

const get = (url: string) => fetch(url, { signal: AbortSignal.timeout(8000) });
/** A catalog's answer, or null, logged by host alone since the address may carry a key. */
async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await get(url);
    if (!res.ok) throw new Error(`status ${res.status}`);
    return await res.json<T>();
  } catch (error) {
    logEvent(
      "cover_lookup_failed",
      { host: new URL(url).host, error: errorMessage(error) },
      { level: "warn" },
    );
    return null;
  }
}

/** Google's "image not available" picture, which it sends with a 200 for a size it does not hold. */
const NO_IMAGE = "3efa8c43e5b4348f303a528c81adf435f0111ea752fe9f0f6241478b60987fa6";

/** The addresses to try for a book's cover, the best first; each is looked up only when the one before it had no picture. */
async function* coverSources(env: Env, title: string, author: string) {
  const first = encodeURIComponent(author.split(",")[0]);
  const google = await getJson<{
    items?: { volumeInfo?: { imageLinks?: Record<string, string> } }[];
  }>(
    `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(`intitle:${title}`)}+inauthor:${first}${env.GOOGLE_BOOKS_API_KEY ? `&key=${env.GOOGLE_BOOKS_API_KEY}` : ""}`,
  );
  const src = google?.items?.[0]?.volumeInfo?.imageLinks?.thumbnail;
  if (src) yield src.replace("zoom=1", "zoom=3").replace("&edge=curl", "");
  const open = await getJson<{ docs?: { cover_i?: number }[] }>(
    `https://openlibrary.org/search.json?title=${encodeURIComponent(title)}&author=${first}`,
  );
  const id = open?.docs?.find((d) => d.cover_i)?.cover_i;
  if (id) yield `https://covers.openlibrary.org/b/id/${id}-L.jpg`;
}

/** Where a cover may be fetched from. The address is a third party's answer (Google's is plain http), so it is not taken on trust. */
const COVER_HOSTS = ["books.google.com", "covers.openlibrary.org"];
/** No cover is this large; a body over it is not read to the end. */
const COVER_MAX_BYTES = 5 * 1024 * 1024;

async function coverUrl(env: Env, title: string, author: string, slug: string) {
  try {
    for await (const src of coverSources(env, title, author)) {
      const from = new URL(src);
      if (!COVER_HOSTS.includes(from.host)) continue;
      from.protocol = "https:";
      const image = await get(from.href);
      const bytes = await readCappedBytes(image, COVER_MAX_BYTES);
      const contentType = bytes && postPhotos.photoKind(bytes);
      if (!image.ok || !bytes || bytes.byteLength < 1024 || !contentType) continue;
      if ((await sha256Hex(bytes)) === NO_IMAGE) continue;
      const key = `${slug}.${contentType === "image/jpeg" ? "jpg" : contentType.slice("image/".length)}`;
      await env.COVERS.put(key, bytes, { httpMetadata: { contentType } });
      return `${COVER_ORIGIN}/${key}`;
    }
    return null;
  } catch (error) {
    logEvent("cover_fetch_failed", { slug, error: errorMessage(error) }, { level: "warn" });
    return null;
  }
}

// A club's page, tried twice: BookNotification is a third party, and one slow answer (a 15 second timeout on 2026-12-07)
// is not worth a failed day.
async function clubPage(page: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`https://booknotification.com/book-clubs/${page}/`, {
        headers: { "User-Agent": "Foxing/1.0" },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`BookNotification ${page}: ${res.status}`);
      return await res.text();
    } catch (error) {
      if (attempt === 2) throw error;
    }
  }
}

export async function runClubPicks(env: Env) {
  const now = new Date();
  const month = now.getUTCMonth() + 1;
  const year = now.getUTCFullYear();
  const db = createDb(env.DB);

  const failed: string[] = [];
  for (const club of await adminRepo.listPickClubsAdmin(db)) {
    if (!club.isActive) continue;
    const page = BN_CLUBS[club.slug];
    if (!page) {
      logEvent("club_picks_no_page", { club: club.slug }, { level: "warn" });
      continue;
    }
    try {
      const pick = pickFromTable(await clubPage(page), month, year);
      if (pick)
        await adminRepo.addFoundPick(db, {
          clubId: club.id,
          month,
          year,
          ...pick,
          notes: "Auto-discovered from booknotification",
        });
    } catch (error) {
      // One club's page being slow, down or redrawn must not stop the other clubs or the covers; the run still fails at
      // the end, naming each page, so the cron check says so.
      failed.push(`${page}: ${errorMessage(error)}`);
    }
  }
  const filled = await fillCovers(env, db);
  if (failed.length > 0) throw new Error(`BookNotification pages failed: ${failed.join("; ")}`);
  return filled;
}

/** A book no catalog has a cover for is looked up again after this long, so it never holds up a newer pick. */
const COVER_RETRY_S = 14 * 86_400;

async function fillCovers(env: Env, db: Db) {
  let filled = 0;
  for (const book of await adminRepo.picksWithoutCover(db, 100)) {
    const looked = `cover-looked:${book.id}`;
    if (await env.APP_KV?.get(looked)) continue;
    const url = await coverUrl(env, book.title, book.author, book.slug);
    if (url) {
      await adminRepo.updateBookAdmin(db, book.id, { coverUrl: url });
      filled++;
    } else await env.APP_KV?.put(looked, "1", { expirationTtl: COVER_RETRY_S });
  }
  return filled;
}
