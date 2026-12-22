// Shared EPUB -> Readium Web Publication explosion: an RWPM manifest.json, its resources and a Readium position list (rel "position-list"),
// so the web reader gets an accurate scrubber. Hrefs are archive-relative paths, resolved against the manifest's self link.
import JSZip from "jszip";
import { cleanBookMarkup } from "./epub-clean";
import { contentsFromNav, contentsFromNcx, readPackage, type ContentsEntry } from "./epub-package";

interface RwpmLink {
  href: string;
  type: string;
  rel?: string[];
  title?: string;
}

export interface RwpmManifest {
  "@context": string;
  metadata: {
    "@type": string;
    title: string;
    author: string | null;
    language: string;
    identifier: string;
  };
  links: RwpmLink[];
  readingOrder: RwpmLink[];
  resources: RwpmLink[];
  toc: { href: string; title: string }[];
}

export interface PositionList {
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
  files: Map<string, Buffer>; // archive-relative path -> bytes (excludes mimetype)
  stats: { readingOrder: number; resources: number; toc: number; positions: number };
}

export const CHARS_PER_POSITION = 1500;

export function stripToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export const UNPACK_LIMIT_MESSAGE = "archive unpacks past the limit";

/** What an archive unpacks to, read from its directory before any file is inflated: a small crafted file can hold gigabytes. */
export function unpackedBytes(zip: JSZip): number {
  return Object.values(zip.files).reduce(
    (sum, f) =>
      sum +
      ((f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0),
    0,
  );
}

/** `maxBytes` caps what the archive unpacks to, read from its directory before any file is inflated: a small crafted file can hold gigabytes. */
export async function explodeEpub(buf: Buffer, maxBytes = Infinity): Promise<ExplodeResult> {
  const zip = await JSZip.loadAsync(buf);
  if (unpackedBytes(zip) > maxBytes) throw new Error(UNPACK_LIMIT_MESSAGE);

  const read = async (path: string) => (await zip.file(path)?.async("string")) ?? null;
  const { title, author, language, identifier, items, spine, navHref, ncxHref } =
    await readPackage(read);

  const linear = spine.filter((s) => s.linear);
  const readingOrder: RwpmLink[] = linear.map(({ href, type }) => ({ href, type }));
  if (readingOrder.length === 0) throw new Error("empty reading order");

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
    toc = readingOrder.map((r, i) => ({ href: r.href, title: `Section ${i + 1}` }));
  }

  // Every entry except mimetype (added by wrappers) is emitted; the OPF stays (harmless).
  const files = new Map<string, Buffer>();
  for (const entry of Object.values(zip.files)) {
    if (entry.dir || entry.name === "mimetype") continue;
    const bytes = await entry.async("nodebuffer");
    files.set(
      entry.name,
      /\.(?:x?html?|svg)$/i.test(entry.name)
        ? Buffer.from(cleanBookMarkup(bytes.toString("utf-8")))
        : bytes,
    );
  }

  // Position list: distribute positions across reading order by stripped-text
  // length (min 1 per resource). totalProgression spans 0..1 across the book.
  const lengths: number[] = [];
  for (const r of readingOrder) {
    const raw = files.get(r.href);
    const chars = raw ? stripToText(raw.toString("utf-8")).length : 0;
    lengths.push(Math.max(1, Math.ceil(chars / CHARS_PER_POSITION)));
  }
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
    metadata: { "@type": "http://schema.org/Book", title, author, language, identifier },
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
    files,
    stats: {
      readingOrder: readingOrder.length,
      resources: resources.length,
      toc: toc.length,
      positions: positions.length,
    },
  };
}

export function tocLinks(entries: ContentsEntry[]): { href: string; title: string }[] {
  // An entry keeps its anchor, so the contents can open a chapter that starts part way down a file.
  return entries.flatMap(({ href, fragment, title }) =>
    href === null
      ? []
      : [{ href: fragment ? `${href}#${encodeURIComponent(fragment)}` : href, title }],
  );
}
