// A book's package file and its contents list, read one file at a time through `read`: the same code serves an archive being
// imported and a book already stored. Hrefs are archive-relative paths; a contents entry keeps its anchor.
import { XMLParser } from "fast-xml-parser";
import { posix } from "node:path";

export type ReadBookFile = (path: string) => Promise<string | null>;

export interface RwpmLink {
  href: string;
  type: string;
  rel?: string[];
  title?: string;
}

export interface ContentsEntry {
  href: string;
  fragment: string | null;
  title: string;
}

export interface BookPackage {
  metadata: { title: string; author: string | null; language: string; identifier: string };
  readingOrder: RwpmLink[];
  /** Everything else in the package; a spine item with linear="no" stays reachable here. */
  resources: RwpmLink[];
  navHref: string | null;
  ncxHref: string | null;
}

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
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

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part; // a stray percent sign
  }
}

/** A link written in the file at `from`, as an archive path and its anchor. */
function resolveLink(from: string, link: string): { href: string; fragment: string | null } {
  const hash = link.indexOf("#");
  const path = hash < 0 ? link : link.slice(0, hash);
  const fragment = hash < 0 ? "" : decode(link.slice(hash + 1));
  return {
    href: posix.normalize(posix.join(posix.dirname(from), decode(path))),
    fragment: fragment || null,
  };
}

export async function readPackage(read: ReadBookFile): Promise<BookPackage> {
  const containerXml = await read("META-INF/container.xml");
  if (!containerXml) throw new Error("missing META-INF/container.xml");
  const opfPath = xml.parse(containerXml)?.container?.rootfiles?.rootfile?.[0]?.["@_full-path"];
  if (!opfPath) throw new Error("no rootfile full-path in container.xml");

  const opfXml = await read(opfPath);
  if (!opfXml) throw new Error(`OPF not found: ${opfPath}`);
  const pkg = xml.parse(opfXml).package;
  const meta = pkg.metadata;
  const manifestItems = pkg.manifest.item as Array<Record<string, string>>;
  const spineRefs = pkg.spine.itemref as Array<Record<string, string>>;
  const byId = new Map(manifestItems.map((it) => [it["@_id"], it]));
  const hrefOf = (item: Record<string, string>) => resolveLink(opfPath, item["@_href"]).href;

  const readingOrder: RwpmLink[] = [];
  for (const ref of spineRefs) {
    if (ref["@_linear"] === "no") continue;
    const item = byId.get(ref["@_idref"]);
    if (item) readingOrder.push({ href: hrefOf(item), type: item["@_media-type"] });
  }
  if (readingOrder.length === 0) throw new Error("empty reading order");

  const linearIds = new Set(
    spineRefs.filter((r) => r["@_linear"] !== "no").map((r) => r["@_idref"]),
  );
  const resources: RwpmLink[] = [];
  let navHref: string | null = null;
  let ncxHref: string | null = null;
  for (const item of manifestItems) {
    const href = hrefOf(item);
    const props = (item["@_properties"] ?? "").split(/\s+/);
    if (props.includes("nav")) navHref = href;
    if (item["@_media-type"] === "application/x-dtbncx+xml") ncxHref = href;
    if (linearIds.has(item["@_id"])) continue;
    const entry: RwpmLink = { href, type: item["@_media-type"] };
    if (props.includes("cover-image")) entry.rel = ["cover"];
    resources.push(entry);
  }

  return {
    metadata: {
      title: textNode(meta["dc:title"]) ?? "Untitled",
      author: textNode(meta["dc:creator"])?.trim() || null,
      language: textNode(meta["dc:language"]) ?? "en",
      identifier: textNode(meta["dc:identifier"]) ?? opfPath,
    },
    readingOrder,
    resources,
    navHref,
    ncxHref,
  };
}

/** The contents list in the book's own order, from the EPUB 3 nav file or else the NCX. Empty when the book has neither. */
export async function readContents(
  read: ReadBookFile,
  pkg: Pick<BookPackage, "navHref" | "ncxHref">,
): Promise<ContentsEntry[]> {
  const fromNav = pkg.navHref ? contentsFromNav(pkg.navHref, await read(pkg.navHref)) : [];
  if (fromNav.length > 0 || !pkg.ncxHref) return fromNav;
  return contentsFromNcx(pkg.ncxHref, await read(pkg.ncxHref));
}

function contentsFromNav(navHref: string, navXml: string | null): ContentsEntry[] {
  if (!navXml) return [];
  const tocMatch = navXml.match(/<nav[^>]*epub:type="[^"]*\btoc\b[^"]*"[^>]*>([\s\S]*?)<\/nav>/i);
  const scope = tocMatch ? tocMatch[1] : navXml;
  const re = /<a[^>]*href="([^"#][^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  const out: ContentsEntry[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(scope)) !== null) {
    const title = m[2]
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (title) out.push({ ...resolveLink(navHref, m[1]), title });
  }
  return out;
}

function contentsFromNcx(ncxHref: string, ncxXml: string | null): ContentsEntry[] {
  if (!ncxXml) return [];
  const out: ContentsEntry[] = [];
  // Nested navPoints (parts holding chapters) are walked depth-first, so the chapters are in the contents too.
  type NavPoint = {
    navLabel?: { text?: unknown };
    content?: Record<string, unknown>;
    navPoint?: NavPoint[];
  };
  const walk = (points: NavPoint[]) => {
    for (const p of points) {
      const title = textNode(p?.navLabel?.text)?.replace(/\s+/g, " ").trim();
      const src = p?.content?.["@_src"];
      if (title && src) out.push({ ...resolveLink(ncxHref, String(src)), title });
      if (Array.isArray(p?.navPoint)) walk(p.navPoint);
    }
  };
  walk(xml.parse(ncxXml)?.ncx?.navMap?.navPoint ?? []);
  return out;
}
