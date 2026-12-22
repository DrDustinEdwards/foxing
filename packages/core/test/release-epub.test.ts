import JSZip from "jszip";
import { compileEpub, PNG } from "./release-fixtures";
import { describe, expect, it } from "vitest";
import { stripToText } from "../src/domain/epub-explode";
import { releaseFileVersion, releaseManifest } from "../src/domain/release-epub";

const doc = (title: string, body: string, head = "") =>
  `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" lang="en" xml:lang="en">` +
  `<head><meta charset="utf-8"/><title>${title}</title>${head}</head><body>${body}</body></html>`;

const meta = {
  identifier: "urn:uuid:6f1c2a1e-0d0b-4a53-9a0e-1f6c8f3b2a10",
  title: "Ça ira & Other Stories",
  author: "Zoë Müller",
  language: "en",
  description: 'A "quoted" <description>',
  rights: "© 2026 Zoë Müller. The writer states this is their own work.",
  modified: new Date("2026-12-22T07:00:00.123Z"),
};
const chapters = [
  { id: "t_1", title: "Title Page", isBody: false, document: doc("Title Page", "<h1>Ça ira</h1>") },
  {
    id: "aB-2",
    title: "Глава первая: «Начало»",
    isBody: true,
    document: doc(
      "Глава первая",
      `<p>Text ${"word ".repeat(700)}</p><p><img src="data:image/png;base64,${PNG.toString("base64")}" alt="dot"/></p>`,
    ),
  },
  {
    id: "c3",
    title: "第三章",
    isBody: true,
    document: doc(
      "第三章",
      '<p><img src="res/OPS/img/%C3%A9t%C3%A9.png" alt="picture"/></p><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><title>s</title><rect width="1" height="1"/></svg><p><a href="ch-aB-2.xhtml">back</a></p>',
      '<link rel="stylesheet" type="text/css" href="res/OPS/css/book.css"/>',
    ),
  },
];
const resources = [
  { path: "res/OPS/img/été.png", type: "image/png", bytes: PNG },
  {
    path: "res/OPS/css/book.css",
    type: "text/css",
    bytes: new TextEncoder().encode("p{margin:0}"),
  },
];

describe("releaseEpubFiles", () => {
  it("writes an EPUB 3 package: mimetype first and stored, every file listed, chapters in order", async () => {
    const bytes = await compileEpub(meta, chapters, resources, "res/OPS/img/été.png");
    if (process.env.RELEASE_EPUB_OUT)
      (await import("node:fs")).writeFileSync(
        `${process.env.RELEASE_EPUB_OUT}/compiled.epub`,
        bytes,
      );

    // The first local file header: signature, method 0 (stored) at byte 8, the name at byte 30, then its bytes.
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(8, true)).toBe(0);
    expect(view.getUint16(28, true)).toBe(0); // no extra field
    expect(new TextDecoder().decode(bytes.subarray(30, 58))).toBe("mimetypeapplication/epub+zip");

    const zip = await JSZip.loadAsync(bytes);
    expect(await zip.file("META-INF/container.xml")!.async("string")).toContain(
      'full-path="OEBPS/package.opf"',
    );
    const opf = await zip.file("OEBPS/package.opf")!.async("string");
    expect(opf).toContain("<dc:title>Ça ira &amp; Other Stories</dc:title>");
    expect(opf).toContain("<dc:creator>Zoë Müller</dc:creator>");
    expect(opf).toContain("<dc:publisher>Foxing Press</dc:publisher>");
    expect(opf).toContain(
      "<dc:description>A &quot;quoted&quot; &lt;description&gt;</dc:description>",
    );
    expect(opf).toContain("<dc:rights>© 2026 Zoë Müller.");
    expect(opf).toContain('<meta property="dcterms:modified">2026-12-22T07:00:00Z</meta>');
    expect(opf).toContain(`unique-identifier="pub-id"`);
    expect(opf).toContain(`<dc:identifier id="pub-id">${meta.identifier}</dc:identifier>`);
    const items = [
      ...opf.matchAll(
        /<item id="([^"]+)" href="([^"]+)" media-type="([^"]+)"(?: properties="([^"]+)")?\/>/g,
      ),
    ].map((m) => m.slice(1, 5));
    expect(items).toEqual([
      ["nav", "nav.xhtml", "application/xhtml+xml", "nav"],
      ["ncx", "toc.ncx", "application/x-dtbncx+xml", undefined],
      ["c0", "ch-t_1.xhtml", "application/xhtml+xml", undefined],
      ["c1", "ch-aB-2.xhtml", "application/xhtml+xml", undefined],
      ["c2", "ch-c3.xhtml", "application/xhtml+xml", "svg"],
      ["r0", "res/OPS/img/%C3%A9t%C3%A9.png", "image/png", "cover-image"],
      ["r1", "res/OPS/css/book.css", "text/css", undefined],
    ]);
    expect([...opf.matchAll(/<itemref idref="([^"]+)"\/>/g)].map((m) => m[1])).toEqual([
      "c0",
      "c1",
      "c2",
    ]);
    // Every listed file is in the archive, and nothing else is.
    expect(
      Object.keys(zip.files)
        .filter((n) => !n.endsWith("/"))
        .sort(),
    ).toEqual(
      [
        "mimetype",
        "META-INF/container.xml",
        "OEBPS/package.opf",
        ...items.map((i) => `OEBPS/${decodeURIComponent(i[1]!)}`),
      ].sort(),
    );
    const nav = await zip.file("OEBPS/nav.xhtml")!.async("string");
    expect(
      [...nav.matchAll(/<li><a href="([^"]+)">([^<]+)<\/a><\/li>/g)].map((m) => [m[1], m[2]]),
    ).toEqual([
      ["ch-t_1.xhtml", "Title Page"],
      ["ch-aB-2.xhtml", "Глава первая: «Начало»"],
      ["ch-c3.xhtml", "第三章"],
    ]);
    expect(await zip.file("OEBPS/toc.ncx")!.async("string")).toContain(
      `content="${meta.identifier}"`,
    );
    expect(await zip.file("OEBPS/ch-c3.xhtml")!.async("string")).toBe(chapters[2].document);
  });

  it("compiles a book with no pictures, description or rights", async () => {
    const bytes = await compileEpub(
      { identifier: "urn:x", title: "T", author: "A", language: "fr", modified: new Date(0) },
      chapters.slice(0, 1),
      [],
    );
    const opf = await (await JSZip.loadAsync(bytes)).file("OEBPS/package.opf")!.async("string");
    expect(opf).not.toMatch(/dc:description|dc:rights|cover-image/);
    expect(opf).toContain("<dc:language>fr</dc:language>");
  });

  it("leaves a chapter or picture whose file is gone out of the package, the contents and the archive", async () => {
    const bytes = await compileEpub(
      meta,
      [chapters[0], { ...chapters[1], document: null }, chapters[2]],
      [{ ...resources[0], bytes: null }, resources[1]],
      "res/OPS/img/été.png",
    );
    const zip = await JSZip.loadAsync(bytes);
    const names = Object.keys(zip.files);
    expect(names).not.toContain("OEBPS/ch-aB-2.xhtml");
    expect(names).not.toContain("OEBPS/res/OPS/img/été.png");
    for (const path of ["OEBPS/package.opf", "OEBPS/nav.xhtml", "OEBPS/toc.ncx"]) {
      const text = await zip.file(path)!.async("string");
      expect(text, path).not.toContain("ch-aB-2.xhtml");
      expect(text, path).not.toContain("Глава первая");
      expect(text, path).toContain("ch-c3.xhtml");
    }
    const opf = await zip.file("OEBPS/package.opf")!.async("string");
    expect(opf).not.toContain("cover-image");
    expect([...opf.matchAll(/<itemref idref="([^"]+)"\/>/g)].map((m) => m[1])).toEqual([
      "c0",
      "c1",
    ]);
    expect(await zip.file("OEBPS/toc.ncx")!.async("string")).toContain('playOrder="2"');
  });
});

describe("releaseManifest", () => {
  it("lists only the chapters given, with a position for every 1,500 characters", () => {
    const open = chapters.slice(0, 2).map((c) => ({ ...c, chars: stripToText(c.document).length }));
    const { manifest, positionList } = releaseManifest(meta, open, resources);
    expect(manifest.readingOrder).toEqual([
      { href: "ch-t_1.xhtml", type: "application/xhtml+xml" },
      { href: "ch-aB-2.xhtml", type: "application/xhtml+xml" },
    ]);
    expect(manifest.toc).toEqual([
      { href: "ch-t_1.xhtml", title: "Title Page" },
      { href: "ch-aB-2.xhtml", title: "Глава первая: «Начало»" },
    ]);
    expect(manifest.resources).toEqual([
      { href: "res/OPS/img/été.png", type: "image/png" },
      { href: "res/OPS/css/book.css", type: "text/css" },
    ]);
    expect(manifest.metadata).toMatchObject({
      title: meta.title,
      author: meta.author,
      language: "en",
    });
    expect(manifest.links.map((l) => l.href)).toEqual(["manifest.json", "position-list.json"]);
    expect(positionList.total).toBe(4); // 1 for the title page, 3 for about 3,500 characters
    expect(positionList.positions.map((p) => p.href)).toEqual([
      "ch-t_1.xhtml",
      "ch-aB-2.xhtml",
      "ch-aB-2.xhtml",
      "ch-aB-2.xhtml",
    ]);
    expect(positionList.positions[2].locations).toEqual({
      position: 3,
      progression: 1 / 3,
      totalProgression: 2 / 3,
    });
    expect(positionList.positions.at(-1)!.locations.totalProgression).toBe(1);
  });
});

describe("releaseFileVersion", () => {
  it("changes with the chapters, their order and their versions", async () => {
    const a = await releaseFileVersion([
      { id: "x", contentVersion: 1 },
      { id: "y", contentVersion: 1 },
    ]);
    expect(a).toMatch(/^[0-9a-f]{24}$/);
    expect(
      await releaseFileVersion([
        { id: "x", contentVersion: 1 },
        { id: "y", contentVersion: 1 },
      ]),
    ).toBe(a);
    expect(
      await releaseFileVersion([
        { id: "x", contentVersion: 2 },
        { id: "y", contentVersion: 1 },
      ]),
    ).not.toBe(a);
    expect(
      await releaseFileVersion([
        { id: "y", contentVersion: 1 },
        { id: "x", contentVersion: 1 },
      ]),
    ).not.toBe(a);
    expect(await releaseFileVersion([{ id: "x", contentVersion: 1 }])).not.toBe(a);
  });
});
