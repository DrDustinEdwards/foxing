// A release as files: the compiled EPUB 3 (the finished ebook, and the file that goes to print) and the web reader's manifest. Both are
// built from the stored chapter documents (ch-<chapter id>.xhtml) and the imported resources under res/; nothing here reads a database
// or holds more than one chapter at a time.
import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { sha256Hex } from "@dustinedwards/site-runtime/encoding";
import { CHARS_PER_POSITION, type PositionList, type RwpmManifest } from "./epub-explode";

export interface EpubChapterSource {
  id: string;
  title: string;
  isBody: boolean;
  /** The stored XHTML; null when the file is gone. */
  read: () => Promise<string | null>;
}

export interface EpubResourceSource {
  /** Starts "res/". */
  path: string;
  type: string;
  open: () => Promise<ReadableStream<Uint8Array> | null>;
}

export interface ReleaseBookMeta {
  identifier: string;
  title: string;
  author: string;
  language: string;
  description?: string | null;
  rights?: string | null;
  modified: Date;
}

const XHTML = "application/xhtml+xml";
const PUBLISHER = "Foxing Press";

const chapterFile = (id: string) => `ch-${id}.xhtml`;

/** A path as a relative URL: each part escaped, the slashes kept. */
function urlPath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

/** What the package document must say about a chapter's markup (EPUB 3.3, manifest item properties). */
function chapterProperties(document: string): string[] {
  const properties: string[] = [];
  if (/<(?:[\w-]+:)?math[\s>]/.test(document)) properties.push("mathml");
  if (/<(?:[\w-]+:)?svg[\s>]/.test(document)) properties.push("svg");
  // Sound and film may stay on another site; pictures may not, and intake refuses or drops them.
  if (/<(?:audio|video|source)\b[^>]*\ssrc\s*=\s*["']https?:/i.test(document))
    properties.push("remote-resources");
  return properties;
}

/**
 * The files of the compiled EPUB 3, in the order they are packed: container.xml, each chapter (read one at a time; its manifest
 * properties are worked out as it passes), each resource, then package.opf, nav.xhtml and toc.ncx, which need to know what came before.
 * A chapter or resource whose file is missing is left out of the book everywhere. Chapters sit at OEBPS/ch-<id>.xhtml and resources at
 * OEBPS/res/..., so the chapters' own links hold; `coverPath` names the resource that is the cover picture. epubStream packs them.
 */
export async function* releaseEpubFiles(
  meta: ReleaseBookMeta,
  chapters: EpubChapterSource[],
  resources: EpubResourceSource[],
  coverPath?: string | null,
): AsyncIterable<{ path: string; body: ReadableStream<Uint8Array> }> {
  const file = (path: string, content: string) => ({
    path,
    body: new Blob([content]).stream() as ReadableStream<Uint8Array>,
  });
  yield file(
    "META-INF/container.xml",
    `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/package.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`,
  );

  const items = [
    `<item id="nav" href="nav.xhtml" media-type="${XHTML}" properties="nav"/>`,
    `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
  ];
  const packed: EpubChapterSource[] = [];
  for (const c of chapters) {
    const document = await c.read();
    if (document === null) continue;
    const properties = chapterProperties(document);
    items.push(
      `<item id="c${packed.length}" href="${urlPath(chapterFile(c.id))}" media-type="${XHTML}"${
        properties.length ? ` properties="${properties.join(" ")}"` : ""
      }/>`,
    );
    packed.push(c);
    yield file(`OEBPS/${chapterFile(c.id)}`, document);
  }
  for (const [i, r] of resources.entries()) {
    const body = await r.open();
    if (!body) continue;
    items.push(
      `<item id="r${i}" href="${escapeHtml(urlPath(r.path))}" media-type="${escapeHtml(r.type)}"${
        r.path === coverPath ? ' properties="cover-image"' : ""
      }/>`,
    );
    yield { path: `OEBPS/${r.path}`, body };
  }

  const language = meta.language || "en";
  const modified = `${meta.modified.toISOString().slice(0, 19)}Z`;
  yield file(
    "OEBPS/package.opf",
    `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="${escapeHtml(language)}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="pub-id">${escapeHtml(meta.identifier)}</dc:identifier>
<dc:title>${escapeHtml(meta.title)}</dc:title>
<dc:creator>${escapeHtml(meta.author)}</dc:creator>
<dc:language>${escapeHtml(language)}</dc:language>
<dc:publisher>${PUBLISHER}</dc:publisher>
${meta.description ? `<dc:description>${escapeHtml(meta.description)}</dc:description>\n` : ""}${
      meta.rights ? `<dc:rights>${escapeHtml(meta.rights)}</dc:rights>\n` : ""
    }<meta property="dcterms:modified">${modified}</meta>
</metadata>
<manifest>
${items.join("\n")}
</manifest>
<spine toc="ncx">
${packed.map((_, i) => `<itemref idref="c${i}"/>`).join("\n")}
</spine>
</package>
`,
  );
  yield file(
    "OEBPS/nav.xhtml",
    `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${escapeHtml(language)}" xml:lang="${escapeHtml(language)}">
<head><meta charset="utf-8"/><title>${escapeHtml(meta.title)}</title></head>
<body>
<nav epub:type="toc" id="toc"><h1>Contents</h1>
<ol>
${packed.map((c) => `<li><a href="${urlPath(chapterFile(c.id))}">${escapeHtml(c.title)}</a></li>`).join("\n")}
</ol>
</nav>
</body>
</html>
`,
  );
  yield file(
    "OEBPS/toc.ncx",
    `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${escapeHtml(language)}">
<head><meta name="dtb:uid" content="${escapeHtml(meta.identifier)}"/></head>
<docTitle><text>${escapeHtml(meta.title)}</text></docTitle>
<navMap>
${packed
  .map(
    (c, i) =>
      `<navPoint id="n${i}" playOrder="${i + 1}"><navLabel><text>${escapeHtml(c.title)}</text></navLabel><content src="${urlPath(chapterFile(c.id))}"/></navPoint>`,
  )
  .join("\n")}
</navMap>
</ncx>
`,
  );
}

/**
 * The web reader's files for the chapters given: a Readium manifest in the shape explodeEpub makes, one contents entry per chapter, and
 * its position list by the same arithmetic. A reader who may open three chapters gets a book of three.
 */
export function releaseManifest(
  meta: ReleaseBookMeta,
  chapters: { id: string; title: string; chars: number }[],
  resources: Pick<EpubResourceSource, "path" | "type">[],
): { manifest: RwpmManifest; positionList: PositionList } {
  const readingOrder = chapters.map((c) => ({ href: chapterFile(c.id), type: XHTML }));
  const counts = chapters.map((c) => Math.max(1, Math.ceil(c.chars / CHARS_PER_POSITION)));
  const total = counts.reduce((a, b) => a + b, 0);
  const positions: PositionList["positions"] = [];
  counts.forEach((count, i) => {
    for (let k = 0; k < count; k++) {
      const position = positions.length + 1;
      positions.push({
        ...readingOrder[i],
        locations: {
          position,
          progression: count > 1 ? k / count : 0,
          totalProgression: total > 1 ? (position - 1) / (total - 1) : 0,
        },
      });
    }
  });
  return {
    manifest: {
      "@context": "https://readium.org/webpub-manifest/context.jsonld",
      metadata: {
        "@type": "http://schema.org/Book",
        title: meta.title,
        author: meta.author,
        language: meta.language,
        identifier: meta.identifier,
      },
      links: [
        { rel: ["self"], href: "manifest.json", type: "application/webpub+json" },
        {
          rel: ["position-list"],
          href: "position-list.json",
          type: "application/vnd.readium.position-list+json",
        },
      ],
      readingOrder,
      resources: resources.map((r) => ({ href: r.path, type: r.type })),
      toc: chapters.map((c) => ({ href: chapterFile(c.id), title: c.title })),
    },
    positionList: { total: positions.length, positions },
  };
}

/** An ETag for the set, without its quotes: it changes when a chapter joins, leaves, moves, is rewritten or renamed. */
export async function releaseFileVersion(
  chapters: { id: string; contentVersion: number; title?: string }[],
): Promise<string> {
  const hash = await sha256Hex(
    chapters.map((c) => `${c.id}:${c.contentVersion}:${c.title ?? ""}`).join("|"),
  );
  return hash.slice(0, 24);
}
