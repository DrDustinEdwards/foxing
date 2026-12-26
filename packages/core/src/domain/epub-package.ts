// Reads an EPUB's own description of itself: the package file (metadata, files, spine) and its contents list. It takes a function that reads
// one file by its archive path, so the same code runs over a zip or over a book already unpacked into storage, one file in memory at a time.
import { XMLParser } from "fast-xml-parser";
import { Parser } from "htmlparser2";
import { decodeHref } from "./chapter-position";

/** A file of the book as text, by its path in the archive; null when the book does not have it. */
export type ReadBookFile = (path: string) => Promise<string | null>;

interface PackageItem {
  id: string;
  href: string;
  type: string;
  properties: string[];
}

export interface EpubPackage {
  title: string;
  author: string | null;
  language: string;
  identifier: string;
  /** What the file says of its rights (dc:rights), when it says. */
  rights: string | null;
  items: PackageItem[];
  spine: { id: string; href: string; type: string; linear: boolean }[];
  navHref: string | null;
  ncxHref: string | null;
}

/** One line of the contents. `href` is null for a heading with no link; `depth` is 1 for the outer level. */
export interface ContentsEntry {
  title: string;
  href: string | null;
  fragment: string | null;
  depth: number;
}

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true, // a package written as <opf:package> is the same package
  parseTagValue: false, // a chapter named "1" or a book named "1984" is text
  htmlEntities: true, // numbered ones too: "&#8212;" in a title
  isArray: (name) => ["item", "itemref", "navPoint", "rootfile"].includes(name),
});

function textNode(v: unknown): string | undefined {
  if (v == null) return undefined;
  if (Array.isArray(v)) return textNode(v[0]); // a repeated element (two dc:title): the first
  if (typeof v === "string") return v;
  if (typeof v === "object" && "#text" in (v as Record<string, unknown>)) {
    return String((v as Record<string, unknown>)["#text"]);
  }
  return undefined;
}

/** A tag's or an attribute's name without its prefix. */
export const localName = (name: string) => name.slice(name.lastIndexOf(":") + 1).toLowerCase();

/** What a part of a book with no title of its own is called. */
export const sectionTitle = (index: number) => `Section ${index + 1}`;

/** An archive path as a relative URL: each part escaped, the slashes kept. */
export const urlPath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

/** A relative path as an archive path. Not node:path: the web app's client loads this module too, and a browser has none. */
export function archivePath(from: string, path: string): string {
  const parts = path.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/** A link written in the file `from`, as an archive path and the decoded part after "#". */
function resolveLink(from: string, link: string): { href: string; fragment: string | null } {
  const hash = link.indexOf("#");
  const path = decodeHref(hash < 0 ? link : link.slice(0, hash));
  return {
    href: path ? archivePath(from, path) : from,
    fragment: (hash >= 0 && decodeHref(link.slice(hash + 1))) || null,
  };
}

export async function readPackage(read: ReadBookFile): Promise<EpubPackage> {
  const container = await read("META-INF/container.xml");
  if (container === null) throw new Error("missing META-INF/container.xml");
  const opfPath = xml.parse(container)?.container?.rootfiles?.rootfile?.[0]?.["@_full-path"];
  if (!opfPath) throw new Error("no rootfile full-path in container.xml");
  const opf = await read(opfPath);
  if (opf === null) throw new Error(`OPF not found: ${opfPath}`);
  const pkg = xml.parse(opf).package;
  if (!pkg?.manifest?.item || !pkg.spine?.itemref) throw new Error(`no package in ${opfPath}`);
  const meta = pkg.metadata ?? {};

  const items = (pkg.manifest.item as Record<string, string>[]).map((it) => ({
    id: it["@_id"],
    href: resolveLink(opfPath, it["@_href"]).href,
    type: it["@_media-type"],
    properties: (it["@_properties"] ?? "").split(/\s+/),
  }));
  const byId = new Map(items.map((it) => [it.id, it]));
  const spine = (pkg.spine.itemref as Record<string, string>[]).flatMap((ref) => {
    const item = byId.get(ref["@_idref"]);
    if (!item) return [];
    return [{ id: item.id, href: item.href, type: item.type, linear: ref["@_linear"] !== "no" }];
  });

  return {
    title: textNode(meta.title) ?? "Untitled",
    author: textNode(meta.creator)?.trim() || null,
    language: textNode(meta.language) ?? "en",
    identifier: textNode(meta.identifier) ?? opfPath,
    rights: textNode(meta.rights)?.trim() || null,
    items,
    spine,
    navHref: items.filter((it) => it.properties.includes("nav")).at(-1)?.href ?? null,
    ncxHref: items.filter((it) => it.type === "application/x-dtbncx+xml").at(-1)?.href ?? null,
  };
}

/** The EPUB 3 contents: the links of the nav marked `toc`, or of the whole file when none is, page and landmark lists left out. */
export async function contentsFromNav(
  read: ReadBookFile,
  navHref: string | null,
): Promise<ContentsEntry[]> {
  const source = navHref === null ? null : await read(navHref);
  if (navHref === null || source === null) return [];
  const found: (ContentsEntry & { list: string })[] = [];
  let list = "";
  let depth = 0;
  let label: { tag: string; href: string | null; text: string } | null = null;
  const parser = new Parser(
    {
      onopentag(name, attrs) {
        const tag = name.toLowerCase();
        if (tag === "nav") list = attrs["epub:type"] ?? attrs["role"] ?? "";
        else if (tag === "li") depth++;
        else if (!label && (tag === "a" || (tag === "span" && depth > 0)))
          label = { tag, href: attrs["href"] ?? null, text: "" };
      },
      ontext(text) {
        if (label) label.text += text;
      },
      onclosetag(name) {
        const tag = name.toLowerCase();
        if (tag === "nav") list = "";
        else if (tag === "li") depth--;
        else if (label?.tag === tag) {
          const title = label.text.replace(/\s+/g, " ").trim();
          const link = label.href ? resolveLink(navHref, label.href) : null;
          const place = { href: link?.href ?? null, fragment: link?.fragment ?? null };
          if (title) found.push({ title, ...place, depth: Math.max(1, depth), list });
          label = null;
        }
      },
    },
    { xmlMode: true, decodeEntities: true },
  );
  parser.end(source);
  const toc = found.filter((e) => /\b(?:doc-)?toc\b/.test(e.list));
  const scope = toc.length ? toc : found.filter((e) => !/page-?list|landmarks/.test(e.list));
  return scope.map(({ list: _list, ...entry }) => entry);
}

/** The EPUB 2 contents, walked depth first, so chapters inside a part are in it too. */
export async function contentsFromNcx(
  read: ReadBookFile,
  ncxHref: string | null,
): Promise<ContentsEntry[]> {
  const source = ncxHref === null ? null : await read(ncxHref);
  if (ncxHref === null || source === null) return [];
  type NavPoint = {
    navLabel?: { text?: unknown };
    content?: Record<string, unknown>;
    navPoint?: NavPoint[];
  };
  const walk = (points: NavPoint[], depth: number): ContentsEntry[] =>
    points.flatMap((p) => {
      const title = textNode(p?.navLabel?.text)?.replace(/\s+/g, " ").trim();
      const src = p?.content?.["@_src"];
      const link = src ? resolveLink(ncxHref, String(src)) : { href: null, fragment: null };
      const inner = Array.isArray(p?.navPoint) ? walk(p.navPoint, depth + 1) : [];
      return title ? [{ title, ...link, depth }, ...inner] : inner;
    });
  return walk(xml.parse(source)?.ncx?.navMap?.navPoint ?? [], 1);
}
