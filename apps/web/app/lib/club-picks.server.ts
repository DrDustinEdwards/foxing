import { slugify } from "@drdustinedwards/site-helpers/slug";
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

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const entities = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&#8217;/g, "'")
    .replace(/&quot;/g, '"');
const text = (s: string) =>
  entities(s.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
const authors = (cell: string) =>
  [...new Set(cell.split(/<[^>]+>/).map((a) => entities(a).replace(/\s+/g, " ").trim()))]
    .filter(Boolean)
    .join(", ");

export function pickFromTable(html: string, month: number, year: number) {
  const table = html.match(/<table id="clublist"[\s\S]*?<\/table>/)?.[0];
  if (!table) return null;
  const wanted = [
    `${MONTHS[month - 1]} ${year}`,
    `${MONTHS[month - 1]} '${String(year).slice(-2)}`,
  ];
  for (const row of table.matchAll(/<tr[\s\S]*?<\/tr>/g)) {
    const cells = [...row[0].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
    if (cells.length < 4 || !wanted.some((w) => text(cells[1]).startsWith(w))) continue;
    const author = authors(cells[2]);
    const title = text(cells[3]);
    return title && author ? { title, author } : null;
  }
  return null;
}

async function coverSource(title: string, author: string) {
  const first = author.split(",")[0];
  try {
    const q = encodeURIComponent(`intitle:${title} inauthor:${first}`);
    const res = await fetch(
      `https://www.googleapis.com/books/v1/volumes?q=${q}&fields=items(volumeInfo(imageLinks))&maxResults=1`,
      { signal: AbortSignal.timeout(5000) },
    );
    const links = (
      (await res.json()) as { items?: { volumeInfo?: { imageLinks?: Record<string, string> } }[] }
    ).items?.[0]?.volumeInfo?.imageLinks;
    const src = links?.thumbnail ?? links?.smallThumbnail;
    if (src) {
      return src
        .replace("http://", "https://")
        .replace("zoom=1", "zoom=3")
        .replace("&edge=curl", "");
    }
  } catch {}
  try {
    const res = await fetch(
      `https://openlibrary.org/search.json?title=${encodeURIComponent(title)}&author=${encodeURIComponent(first)}&fields=cover_i&limit=1`,
      { signal: AbortSignal.timeout(5000) },
    );
    const id = ((await res.json()) as { docs?: { cover_i?: number }[] }).docs?.[0]?.cover_i;
    if (id) return `https://covers.openlibrary.org/b/id/${id}-L.jpg`;
  } catch {}
  return null;
}

async function coverUrl(env: Env, title: string, author: string, slug: string) {
  try {
    const src = await coverSource(title, author);
    if (!src) return null;
    const image = await fetch(src, { signal: AbortSignal.timeout(8000) });
    const bytes = await image.arrayBuffer();
    if (!image.ok || bytes.byteLength < 1024) return null;
    const key = `${slug}.jpg`;
    await env.COVERS.put(key, bytes, { httpMetadata: { contentType: "image/jpeg" } });
    return `${COVER_ORIGIN}/${key}`;
  } catch {
    return null;
  }
}

export async function runClubPicks(env: Env, now = new Date()) {
  const month = now.getUTCMonth() + 1;
  const year = now.getUTCFullYear();
  const clubs = await env.DB.prepare(
    "SELECT id, slug FROM external_book_clubs WHERE is_active = 1",
  ).all<{
    id: string;
    slug: string;
  }>();
  const published: string[] = [];

  for (const club of clubs.results) {
    const page = BN_CLUBS[club.slug];
    if (!page) continue;
    const res = await fetch(`https://booknotification.com/book-clubs/${page}/`, {
      headers: { "User-Agent": "Foxing/1.0 (foxing.app; book discovery)" },
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!res?.ok) throw new Error(`BookNotification ${page}: ${res?.status ?? "unreachable"}`);
    const pick = pickFromTable(await res.text(), month, year);
    if (!pick) continue;

    const exists = await env.DB.prepare(
      "SELECT 1 FROM external_book_club_picks WHERE club_id = ? AND pick_month = ? AND pick_year = ?",
    )
      .bind(club.id, month, year)
      .first();
    if (exists) continue;

    const lastName = pick.author.split(",")[0].split(" ").pop() ?? "unknown";
    let bookId = (
      await env.DB.prepare(
        "SELECT id FROM books WHERE lower(title) = lower(?) AND instr(lower(author), ?) > 0 LIMIT 1",
      )
        .bind(pick.title, lastName.toLowerCase())
        .first<{ id: string }>()
    )?.id;
    const at = now.getTime();
    if (!bookId) {
      bookId = crypto.randomUUID();
      const slug = `${slugify(pick.title, { max: 60 })}-${slugify(lastName)}`;
      await env.DB.prepare(
        `INSERT OR IGNORE INTO books (id, title, author, author_slug, slug, source, source_type, language,
           subjects, mood_tags, content_warnings, is_staff_pick, rating_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'community', 'community', 'en', '[]', '[]', '[]', 0, 0, ?, ?)`,
      )
        .bind(bookId, pick.title, pick.author, slugify(pick.author), slug, at, at)
        .run();
      bookId = (
        await env.DB.prepare("SELECT id FROM books WHERE slug = ?")
          .bind(slug)
          .first<{ id: string }>()
      )?.id;
      if (!bookId) continue;
    }

    await env.DB.prepare(
      `INSERT INTO external_book_club_picks (id, club_id, book_id, pick_month, pick_year, notes, auto_source,
         auto_confidence, is_auto_discovered, is_published, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'Auto-discovered from booknotification', 'booknotification', 1, 1, 1, ?, ?)`,
    )
      .bind(crypto.randomUUID(), club.id, bookId, month, year, at, at)
      .run();
    published.push(`${club.slug}: ${pick.title}`);
  }
  return { month, year, published, covers: await fillCovers(env) };
}

async function fillCovers(env: Env) {
  const books = await env.DB.prepare(
    `SELECT id, title, author, slug FROM books WHERE cover_url IS NULL AND id IN
       (SELECT book_id FROM external_book_club_picks WHERE auto_source = 'booknotification') LIMIT 100`,
  ).all<{ id: string; title: string; author: string; slug: string }>();
  let filled = 0;
  for (const book of books.results) {
    const url = await coverUrl(env, book.title, book.author, book.slug);
    if (!url) continue;
    await env.DB.prepare("UPDATE books SET cover_url = ?, updated_at = ? WHERE id = ?")
      .bind(url, Date.now(), book.id)
      .run();
    filled++;
  }
  return filled;
}
