// Shared EPUB -> Readium Web Publication explosion: an RWPM manifest.json, its resources and a Readium position list (rel "position-list"),
// so the web reader gets an accurate scrubber. Files are read, cleaned and put one at a time, never the whole book. Hrefs are archive-relative paths, resolved against the manifest's self link.
import { cleanBookMarkup } from "./epub-clean";
import {
  contentsFromNav,
  contentsFromNcx,
  readPackage,
  sectionTitle,
  type ContentsEntry,
} from "./epub-package";
import { BookFileError, TOO_LARGE, UNREADABLE, type Zip } from "./zip";

interface RwpmLink {
  href: string;
  type: string;
  rel?: string[];
  title?: string;
}

interface RwpmManifest {
  "@context": string;
  metadata: {
    "@type": string;
    title: string;
    author: string | null;
    language: string;
    identifier: string;
    /** What the book's own file says of its rights, when it says. */
    rights?: string | null;
  };
  links: RwpmLink[];
  readingOrder: RwpmLink[];
  resources: RwpmLink[];
  toc: { href: string; title: string }[];
}

interface PositionList {
  total: number;
  positions: Array<{
    href: string;
    type: string;
    title?: string;
    locations: { position: number; progression: number; totalProgression: number };
  }>;
}

export interface ExplodeResult {
  manifest: RwpmManifest;
  positionList: PositionList;
  stats: { readingOrder: number; resources: number; toc: number; positions: number };
}

/** Stores one file of the book: its archive-relative path, its exact size and its bytes. */
export type PutFile = (
  path: string,
  size: number,
  chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
) => Promise<void>;

/** The uploaded file as it came, a Kindle one too, kept beside the files made from it. */
export const ORIGINAL_FILE = "book.epub";
// Names Foxing writes itself, and mimetype (added by wrappers): an archive's own file of the name is left out.
const RESERVED = new Set(["mimetype", "manifest.json", "position-list.json", ORIGINAL_FILE]);

export const CHARS_PER_POSITION = 1500;
const MAX_POSITIONS = 20_000; // a longer book gets longer positions, so the list stays small
const MAX_XML_BYTES = 2 * 1024 * 1024; // the package file, contents and the like are parsed whole
// Cleaning markup is most of the work, and a Worker gets 30 seconds of it. The Bible is about 10 MB.
const MAX_PAGE_BYTES = 30 * 1024 * 1024;
/** A file up to this size is held while it is stored, one at a time; a larger one goes through as it is read. */
export const HELD_BYTES = 4 * 1024 * 1024;

/** Counts text as it would read with each run of white space as one space. */
function textCounter() {
  let chars = 0;
  let gap = false;
  return {
    add(text: string) {
      for (const word of text.matchAll(/\s+|\S+/g)) {
        if (word[0].trim() === "") gap = true;
        else {
          chars += word[0].length + (gap && chars > 0 ? 1 : 0);
          gap = false;
        }
      }
    },
    total: () => chars,
  };
}

/** A small file as text; null when the archive has none of that name. */
export async function readEntryText(zip: Zip, name: string): Promise<string | null> {
  const entry = zip.entries.get(name);
  if (!entry) return null;
  if (entry.size > MAX_XML_BYTES) throw new BookFileError(TOO_LARGE);
  const chunks: Uint8Array[] = [];
  for await (const chunk of zip.read(entry)) chunks.push(chunk);
  return new TextDecoder().decode(
    await new Blob(chunks as Uint8Array<ArrayBuffer>[]).arrayBuffer(),
  );
}

export async function explodeEpub(zip: Zip, put: PutFile): Promise<ExplodeResult> {
  const read = (path: string) => readEntryText(zip, path);
  const { title, author, language, identifier, rights, items, spine, navHref, ncxHref } =
    await readPackage(read);

  const linear = spine.filter((s) => s.linear);
  const readingOrder: RwpmLink[] = linear.map(({ href, type }) => ({ href, type }));
  // A reading order longer than the archive repeats itself, which no real book does.
  if (readingOrder.length === 0 || readingOrder.length > zip.entries.size)
    throw new BookFileError(UNREADABLE);

  // Spine items with linear="no" are not in the reading order but must stay reachable, so they are listed as resources.
  const linearIds = new Set(linear.map((s) => s.id));
  const resources: RwpmLink[] = items
    .filter((it) => !linearIds.has(it.id))
    .map(({ href, type, properties }) =>
      properties.includes("cover-image") ? { href, type, rel: ["cover"] } : { href, type },
    );

  let toc = tocLinks(await contentsFromNav(read, navHref));
  if (toc.length === 0) toc = tocLinks(await contentsFromNcx(read, ncxHref));
  if (toc.length === 0) {
    toc = readingOrder.map((r, i) => ({ href: r.href, title: sectionTitle(i) }));
  }

  // Every entry is emitted but the reserved names; the OPF stays (harmless). Whatever the book calls a page is cleaned,
  // whatever its name ends in.
  const pages = new Set(
    [...readingOrder, ...resources]
      .filter((l) => /^(?:application\/xhtml\+xml|text\/html|image\/svg\+xml)\b/i.test(l.type))
      .map((l) => l.href),
  );
  const files = [...zip.entries.values()].filter((entry) => !RESERVED.has(entry.name));
  const isPage = (name: string) => pages.has(name) || /\.(?:x?html?|svg)$/i.test(name);
  const pageBytes = files.reduce((sum, f) => sum + (isPage(f.name) ? f.size : 0), 0);
  if (pageBytes > MAX_PAGE_BYTES) throw new BookFileError(TOO_LARGE);
  const chars = new Map<string, number>();
  for (const entry of files) {
    if (!isPage(entry.name)) {
      await put(entry.name, entry.size, zip.read(entry));
      continue;
    }
    // Storage needs a file's size before its bytes, so a page too large to hold is cleaned twice: to measure, then to store.
    const text = textCounter();
    let size = 0;
    let held: Uint8Array[] = [];
    for await (const chunk of cleanBookMarkup(zip.read(entry), text.add)) {
      size += chunk.byteLength;
      if (size <= HELD_BYTES) held.push(chunk);
      else held = [];
    }
    chars.set(entry.name, text.total());
    await put(entry.name, size, size <= HELD_BYTES ? held : cleanBookMarkup(zip.read(entry)));
  }

  // Position list: distribute positions across reading order by text length (min 1 per resource). totalProgression spans
  // 0..1 across the book.
  const textLengths = readingOrder.map((r) => chars.get(r.href) ?? 0);
  const perPosition = Math.max(
    CHARS_PER_POSITION,
    textLengths.reduce((a, b) => a + b, 0) / MAX_POSITIONS,
  );
  const lengths = textLengths.map((n) => Math.max(1, Math.ceil(n / perPosition)));
  const totalPositions = lengths.reduce((a, b) => a + b, 0);
  const positions: PositionList["positions"] = [];
  let pos = 0;
  for (let ri = 0; ri < readingOrder.length; ri++) {
    const count = lengths[ri];
    for (let k = 0; k < count; k++) {
      pos++;
      positions.push({
        href: readingOrder[ri].href,
        type: readingOrder[ri].type,
        locations: {
          position: pos,
          progression: count > 1 ? k / count : 0,
          totalProgression: totalPositions > 1 ? (pos - 1) / (totalPositions - 1) : 0,
        },
      });
    }
  }
  const positionList: PositionList = { total: positions.length, positions };

  const manifest: RwpmManifest = {
    "@context": "https://readium.org/webpub-manifest/context.jsonld",
    metadata: { "@type": "http://schema.org/Book", title, author, language, identifier, rights },
    links: [
      { rel: ["self"], href: "manifest.json", type: "application/webpub+json" },
      {
        rel: ["position-list"],
        href: "position-list.json",
        type: "application/vnd.readium.position-list+json",
      },
    ],
    readingOrder,
    resources,
    toc,
  };

  return {
    manifest,
    positionList,
    stats: {
      readingOrder: readingOrder.length,
      resources: resources.length,
      toc: toc.length,
      positions: positions.length,
    },
  };
}

function tocLinks(entries: ContentsEntry[]): { href: string; title: string }[] {
  // An entry keeps its anchor, so the contents can open a chapter that starts part way down a file.
  return entries.flatMap(({ href, fragment, title }) =>
    href === null
      ? []
      : [{ href: fragment ? `${href}#${encodeURIComponent(fragment)}` : href, title }],
  );
}
