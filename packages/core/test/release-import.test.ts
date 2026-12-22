import JSZip from "jszip";
import { compileEpub, PNG } from "./release-fixtures";
import { describe, expect, it } from "vitest";
import { UNPACK_LIMIT_MESSAGE } from "../src/domain/epub-explode";
import { placeChapterIds, splitEpub } from "../src/domain/release-import";

const page = (body: string, head = "") =>
  `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title>${head}</head><body class="bk">${body}</body></html>`;

interface Fixture {
  docs: Record<string, string>;
  /** Extra manifest items: path to media type. */
  extra?: Record<string, { type: string; data: Buffer | string; properties?: string }>;
  nav?: string;
  ncx?: string;
  nonLinear?: string[];
  other?: Record<string, string>;
}

async function epub(f: Fixture): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip");
  zip.file(
    "META-INF/container.xml",
    '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  const names = Object.keys(f.docs);
  const items = names.map(
    (n, i) => `<item id="d${i}" href="${n}" media-type="application/xhtml+xml"/>`,
  );
  Object.entries(f.extra ?? {}).forEach(([path, e], i) => {
    items.push(
      `<item id="x${i}" href="${path}" media-type="${e.type}"${e.properties ? ` properties="${e.properties}"` : ""}/>`,
    );
    zip.file(`OPS/${path}`, e.data);
  });
  if (f.nav) {
    items.push(
      '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    );
    zip.file("OPS/nav.xhtml", f.nav);
  }
  if (f.ncx) {
    items.push('<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>');
    zip.file("OPS/toc.ncx", f.ncx);
  }
  zip.file(
    "OPS/book.opf",
    `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">` +
      `<dc:identifier id="id">urn:x</dc:identifier><dc:title>The Long Way</dc:title><dc:creator>Ada Río</dc:creator><dc:language>en</dc:language></metadata>` +
      `<manifest>${items.join("")}</manifest><spine>${names
        .map((n, i) => `<itemref idref="d${i}"${f.nonLinear?.includes(n) ? ' linear="no"' : ""}/>`)
        .join("")}</spine></package>`,
  );
  for (const [n, body] of Object.entries(f.docs)) zip.file(`OPS/${n}`, body);
  for (const [n, body] of Object.entries(f.other ?? {})) zip.file(n, body);
  const bytes = await zip.generateAsync({ type: "uint8array" });
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

const nav = (links: string) =>
  `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>${links}</ol></nav>` +
  `<nav epub:type="page-list"><ol><li><a href="text/all.xhtml#pg1">1</a></li></ol></nav></body></html>`;

const bodyOf = (document: string) => /<body[^>]*>([\s\S]*)<\/body>/.exec(document)![1];
const MAX = 40 * 1024 * 1024;

describe("splitEpub", () => {
  it("splits one file at the ids its contents name, closing and reopening the open elements", async () => {
    const out = await splitEpub(
      await epub({
        docs: {
          "text/all.xhtml": page(
            '<div class="wrap" id="w"><p>Before any heading.</p><section class="s"><h2 id="c1">One</h2><p>First &amp; foremost&nbsp;here.<br/></p>' +
              '<span id="pg1"/><h2 id="c2">Two</h2><p>Second.</p></section></div>',
          ),
        },
        nav: nav(
          '<li><a href="text/all.xhtml#c1">Chapter <em>One</em></a></li><li><a href="text/all.xhtml#c2">Chapter Two</a></li>' +
            '<li><a href="text/all.xhtml#c1">Again</a></li><li><a href="gone.xhtml">Gone</a></li>',
        ),
      }),
      MAX,
    );
    // The text ahead of the first chapter is the first chapter's.
    expect(out.chapters.map((c) => c.title)).toEqual(["Chapter One", "Chapter Two"]);
    expect(bodyOf(out.chapters[0].document)).toBe(
      '<div class="wrap" id="w"><p>Before any heading.</p><section class="s"><h2 id="c1">One</h2><p>First &amp; foremost\u00a0here.<br/></p><span id="pg1"></span></section></div>',
    );
    expect(bodyOf(out.chapters[1].document)).toBe(
      '<div class="wrap"><section class="s"><h2 id="c2">Two</h2><p>Second.</p></section></div>',
    );
    expect(out.chapters[1].document).toContain('<body class="bk">');
    expect(out.chapters[1].document).toContain("<title>Chapter Two</title>");
    expect(out).toMatchObject({ title: "The Long Way", author: "Ada Río", language: "en" });
  });

  it("reads a nested NCX, not its page list, and gives a file the contents leave out to the chapter before", async () => {
    const out = await splitEpub(
      await epub({
        docs: {
          "a.xhtml": page("<h1>Part One</h1>"),
          "b.xhtml": page("<p>Chapter text.</p>"),
          "c.xhtml": page("<p>Carried over.</p>"),
          "notes.xhtml": page('<p id="n1">A note.</p>'),
        },
        nonLinear: ["notes.xhtml"],
        ncx:
          '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><docTitle><text>Book</text></docTitle><navMap>' +
          '<navPoint id="p1"><navLabel><text>Part One</text></navLabel><content src="a.xhtml"/>' +
          '<navPoint id="p2"><navLabel><text>I. The Start</text></navLabel><content src="b.xhtml#nowhere"/></navPoint></navPoint></navMap>' +
          '<pageList><pageTarget id="pt"><navLabel><text>1</text></navLabel><content src="c.xhtml"/></pageTarget></pageList></ncx>',
      }),
      MAX,
    );
    expect(out.chapters.map((c) => [c.title, c.isBody])).toEqual([
      ["Part One", false],
      ["I. The Start", true],
    ]);
    expect(bodyOf(out.chapters[1].document)).toBe(
      '<p>Chapter text.</p><div class="bk"><p>Carried over.</p></div><div class="bk"><p id="n1">A note.</p></div>',
    );
  });

  it("makes one chapter a file when there are no contents, and marks front matter by its title", async () => {
    const out = await splitEpub(
      await epub({
        docs: {
          "1.xhtml": page("<p>One.</p>"),
          "2.xhtml": page("<p> </p>"),
          "3.xhtml": page("<p>Three.</p>"),
        },
      }),
      MAX,
    );
    // One document for each chapter extractChapters finds, a file with no text included.
    expect(out.chapters.map((c) => c.title)).toEqual(["Section 1", "Section 2", "Section 3"]);
    expect(bodyOf(out.chapters[1].document)).toBe("");
    expect(bodyOf(out.chapters[2].document)).toBe("<p>Three.</p>");

    const titled = await splitEpub(
      await epub({
        docs: { "1.xhtml": page("<p>©</p>"), "2.xhtml": page(`<p>${"word ".repeat(60)}</p>`) },
        nav: nav(
          '<li><a href="1.xhtml">Copyright</a></li><li><a href="2.xhtml">Part Two: The Sea</a></li>',
        ),
      }),
      MAX,
    );
    expect(titled.chapters.map((c) => c.isBody)).toEqual([false, true]);
  });

  it("moves pictures and styles under res/ and points every link at them", async () => {
    const out = await splitEpub(
      await epub({
        docs: {
          "text/one.xhtml": page(
            '<p style="background:url(../img/a%20b.png)"><img src="../img/a%20b.png" alt="x"/><img src="https://tracker.example/p.gif"/>' +
              '<img src="missing.png"/><a href="two.xhtml#end">on</a><a href="two.xhtml#nope">top</a><a href="lost.xhtml">lost</a>' +
              '<a href="https://example.com/">out</a><a href="#here" id="here">self</a></p>',
            '<link rel="stylesheet" href="../css/book.css"/><style>p{background:url("../img/a%20b.png")}</style>',
          ),
          "text/two.xhtml": page('<p>Two.</p><p id="end">End.</p>'),
        },
        extra: {
          "img/a b.png": { type: "image/png", data: PNG, properties: "cover-image" },
          "css/book.css": { type: "text/css", data: "p{margin:0}" },
        },
        nav: nav(
          '<li><a href="text/one.xhtml">One</a></li><li><a href="text/two.xhtml">Two</a></li>',
        ),
      }),
      MAX,
    );
    expect([...out.resources.keys()].sort()).toEqual([
      "res/OPS/css/book.css",
      "res/OPS/img/a b.png",
    ]);
    expect(out.resourceTypes.get("res/OPS/img/a b.png")).toBe("image/png");
    expect(out.coverPath).toBe("res/OPS/img/a b.png");
    const one = out.chapters[0].document;
    expect(one).toContain('<link rel="stylesheet" type="text/css" href="res/OPS/css/book.css"/>');
    expect(one).toContain('<style>p{background:url("res/OPS/img/a%20b.png")}</style>');
    expect(bodyOf(one)).toBe(
      '<p style="background:url(&quot;res/OPS/img/a%20b.png&quot;)"><img src="res/OPS/img/a%20b.png" alt="x"/><img/><img/>' +
        '<a href="ch-{{1}}.xhtml#end">on</a><a href="ch-{{1}}.xhtml">top</a><a>lost</a>' +
        '<a href="https://example.com/">out</a><a href="ch-{{0}}.xhtml#here" id="here">self</a></p>',
    );
    expect(placeChapterIds(one, ["aa", "bb"])).toContain('href="ch-bb.xhtml#end"');
  });

  it("drops what a book must not run", async () => {
    const out = await splitEpub(
      await epub({
        docs: {
          "1.xhtml": page(
            '<p onclick="x()">Text<script>alert(1)</script><a href="javascript:alert(1)">x</a><iframe src="https://x.example"/></p>',
          ),
        },
      }),
      MAX,
    );
    expect(bodyOf(out.chapters[0].document)).toBe("<p>Text<a>x</a></p>");
  });

  it("refuses DRM, an archive past the cap and a file with no text", async () => {
    const drm = await epub({
      docs: { "1.xhtml": page("<p>x</p>") },
      other: {
        "META-INF/encryption.xml":
          '<encryption><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/></encryption>',
      },
    });
    await expect(splitEpub(drm, MAX)).rejects.toThrow(/DRM/);
    const big = await epub({ docs: { "1.xhtml": page(`<p>${"x".repeat(5000)}</p>`) } });
    await expect(splitEpub(big, 1000)).rejects.toThrow(UNPACK_LIMIT_MESSAGE);
    await expect(splitEpub(await epub({ docs: { "1.xhtml": page("") } }), MAX)).rejects.toThrow();
    await expect(
      splitEpub(new TextEncoder().encode("not a zip").buffer as ArrayBuffer, MAX),
    ).rejects.toThrow();
  });

  it("compiles back into an EPUB whose chapters and pictures are all listed", async () => {
    const split = await splitEpub(
      await epub({
        docs: {
          "text/all.xhtml": page(
            '<h2 id="c1">Één</h2><p><img src="../img/p.png" alt="p"/> <a href="#c2">next</a></p><h2 id="c2">Zwei</h2><p>Text.</p>',
            '<link rel="stylesheet" href="../css/book.css"/>',
          ),
        },
        extra: {
          "img/p.png": { type: "image/png", data: PNG },
          "css/book.css": { type: "text/css", data: "p{margin:0}" },
        },
        nav: nav(
          '<li><a href="text/all.xhtml#c1">Één</a></li><li><a href="text/all.xhtml#c2">Zwei</a></li>',
        ),
      }),
      MAX,
    );
    const ids = split.chapters.map((_, i) => `id${i}`);
    const bytes = await compileEpub(
      {
        identifier: "urn:uuid:6f1c2a1e-0d0b-4a53-9a0e-1f6c8f3b2a10",
        title: split.title,
        author: split.author ?? "",
        language: split.language,
        modified: new Date(0),
      },
      split.chapters.map((c, i) => ({
        id: ids[i],
        ...c,
        document: placeChapterIds(c.document, ids),
      })),
      [...split.resources].map(([path, b]) => ({
        path,
        bytes: b,
        type: split.resourceTypes.get(path)!,
      })),
      split.coverPath,
    );
    if (process.env.RELEASE_EPUB_OUT)
      (await import("node:fs")).writeFileSync(`${process.env.RELEASE_EPUB_OUT}/import.epub`, bytes);
    const zip = await JSZip.loadAsync(bytes);
    expect(
      Object.keys(zip.files)
        .filter((n) => !n.endsWith("/"))
        .sort(),
    ).toEqual([
      "META-INF/container.xml",
      "OEBPS/ch-id0.xhtml",
      "OEBPS/ch-id1.xhtml",
      "OEBPS/nav.xhtml",
      "OEBPS/package.opf",
      "OEBPS/res/OPS/css/book.css",
      "OEBPS/res/OPS/img/p.png",
      "OEBPS/toc.ncx",
      "mimetype",
    ]);
    expect(await zip.file("OEBPS/ch-id0.xhtml")!.async("string")).toContain(
      '<a href="ch-id1.xhtml#c2">next</a>',
    );
  });
});
