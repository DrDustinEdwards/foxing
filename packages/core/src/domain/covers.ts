// A book's cover, copied once into Foxing's own bucket from Google Books or Open Library, for a book Foxing holds no text for.
import { readCappedBytes } from "@dustinedwards/site-runtime/body";
import { sha256Hex } from "@dustinedwards/site-runtime/encoding";
import { errorMessage, logEvent } from "@dustinedwards/site-runtime/log";
import { COVER_ORIGIN } from "../origins";
import { photoKind } from "./post-photos";

/** Who is asking: Open Library asks each app to name itself and a contact (openlibrary.org/developers/api). */
const USER_AGENT = "Foxing/1.0 (https://foxing.app; hello@foxing.app)";

/** One ask, tried once more inside the same time limit when the connection drops, as Open Library's sometimes does. */
const get = (url: string, ms = 8000) => {
  const signal = AbortSignal.timeout(ms);
  const ask = () => fetch(url, { headers: { "User-Agent": USER_AGENT }, signal });
  return ask().catch((error: unknown) => (signal.aborted ? Promise.reject(error) : ask()));
};

/** A catalog's answer, or null, logged by host alone since the address may carry a key. */
export async function getJson<T>(url: string, ms?: number): Promise<T | null> {
  try {
    const res = await get(url, ms);
    if (!res.ok) throw new Error(`status ${res.status}`);
    return await res.json<T>();
  } catch (error) {
    logEvent(
      "book_lookup_failed",
      { host: new URL(url).host, error: errorMessage(error) },
      { level: "warn" },
    );
    return null;
  }
}

/** Google's "image not available" picture, which it sends with a 200 for a size it does not hold. */
const NO_IMAGE = "3efa8c43e5b4348f303a528c81adf435f0111ea752fe9f0f6241478b60987fa6";

/** Open Library's picture of a cover it holds, by the cover's own number. */
export const openLibraryCover = (id: number, size: "M" | "L") =>
  `https://covers.openlibrary.org/b/id/${id}-${size}.jpg`;

/** The addresses to try for a book's cover, the best first; each is looked up only when the one before it had no picture. */
export async function* coverSources(googleKey: string | undefined, title: string, author: string) {
  const first = encodeURIComponent(author.split(",")[0]);
  const google = await getJson<{
    items?: { volumeInfo?: { imageLinks?: Record<string, string> } }[];
  }>(
    `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(`intitle:${title}`)}+inauthor:${first}${googleKey ? `&key=${googleKey}` : ""}`,
  );
  const src = google?.items?.[0]?.volumeInfo?.imageLinks?.thumbnail;
  if (src) yield src.replace("zoom=1", "zoom=3").replace("&edge=curl", "");
  const open = await getJson<{ docs?: { cover_i?: number }[] }>(
    `https://openlibrary.org/search.json?title=${encodeURIComponent(title)}&author=${first}&fields=cover_i`,
  );
  const id = open?.docs?.find((d) => d.cover_i)?.cover_i;
  if (id) yield openLibraryCover(id, "L");
}

/** Where a cover may be fetched from. The address is a third party's answer (Google's is plain http), so it is not taken on trust. */
const COVER_HOSTS = ["books.google.com", "covers.openlibrary.org"];
/** No cover is this large; a body over it is not read to the end. */
const COVER_MAX_BYTES = 5 * 1024 * 1024;

/** The picture at a catalog's address, or null when it holds none there. */
export async function fetchCover(src: string) {
  const from = new URL(src);
  if (!COVER_HOSTS.includes(from.host)) return null;
  from.protocol = "https:";
  const image = await get(from.href);
  const bytes = await readCappedBytes(image, COVER_MAX_BYTES);
  const contentType = bytes && photoKind(bytes);
  if (!image.ok || !bytes || bytes.byteLength < 1024 || !contentType) return null;
  return (await sha256Hex(bytes)) === NO_IMAGE ? null : { bytes, contentType };
}

/** The first of `sources` that is a picture, stored under the book's slug: its address, or null when none is. */
export async function storeCover(
  bucket: R2Bucket,
  slug: string,
  sources: AsyncIterable<string> | Iterable<string>,
) {
  try {
    for await (const src of sources) {
      const cover = await fetchCover(src);
      if (!cover) continue;
      const { bytes, contentType } = cover;
      const key = `${slug}.${contentType === "image/jpeg" ? "jpg" : contentType.slice("image/".length)}`;
      await bucket.put(key, bytes, { httpMetadata: { contentType } });
      return `${COVER_ORIGIN}/${key}`;
    }
    return null;
  } catch (error) {
    logEvent("cover_fetch_failed", { slug, error: errorMessage(error) }, { level: "warn" });
    return null;
  }
}
