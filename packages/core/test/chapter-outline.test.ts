import { describe, expect, it } from "vitest";
import { archiveHref, chapterAt, outlineChapters } from "../src/domain/chapter-outline";

const words = (n: number, w = "word") => Array.from({ length: n }, () => w).join(" ");
const page = (body: string) =>
  `<html><head><title>Ignored title</title></head><body>${body}</body></html>`;

describe("outlineChapters", () => {
  it("gives a book with no contents one chapter per file", () => {
    const out = outlineChapters(
      [],
      [
        { href: "a.xhtml", markup: page(words(100)) },
        { href: "b.xhtml", markup: page(words(100)) },
      ],
    );
    expect(out.map((c) => c.title)).toEqual(["Section 1", "Section 2"]);
    expect(out[1].spans).toEqual([{ href: "b.xhtml", from: 0, to: 1, weight: 1 }]);
  });

  it("splits one file at its anchors, by text length", () => {
    const markup = page(
      `<h2 id="c1">One</h2><p>${words(100)}</p><h2 id='c2'>Two</h2><p>${words(300)}</p>`,
    );
    const out = outlineChapters(
      [
        { href: "book.xhtml", fragment: "c1", title: "One" },
        { href: "book.xhtml", fragment: "c2", title: "Two" },
      ],
      [{ href: "book.xhtml", markup }],
    );
    expect(out[0].startProgression).toBe(0);
    expect(out[1].startProgression).toBeGreaterThan(0.24);
    expect(out[1].startProgression).toBeLessThan(0.26);
    expect(out[0].spans).toEqual([
      { href: "book.xhtml", from: 0, to: out[1].startProgression, weight: 1 },
    ]);
    expect(out[1].spans[0]).toMatchObject({ from: out[1].startProgression, to: 1 });
  });

  it("gives a file the contents never names to the chapter before it, weighted by its text", () => {
    const out = outlineChapters(
      [
        { href: "c1.xhtml", fragment: null, title: "Chapter 1" },
        { href: "c2.xhtml", fragment: null, title: "Chapter 2" },
      ],
      [
        { href: "cover.xhtml", markup: page("") },
        { href: "c1.xhtml", markup: page(words(300)) },
        { href: "c1b.xhtml", markup: page(words(100)) },
        { href: "c2.xhtml", markup: page(words(100)) },
      ],
    );
    expect(out[0].spans.map((s) => s.href)).toEqual(["cover.xhtml", "c1.xhtml", "c1b.xhtml"]);
    expect(out[0].spans.map((s) => Math.round(s.weight * 100))).toEqual([0, 75, 25]);
    expect(out[1].spans.map((s) => s.href)).toEqual(["c2.xhtml"]);
  });

  it("marks front matter, short pages and part headings as not body", () => {
    const out = outlineChapters(
      [
        { href: "t.xhtml", fragment: null, title: "Title Page" },
        { href: "p.xhtml", fragment: null, title: "Part One" },
        { href: "c.xhtml", fragment: null, title: "Chapter 1" },
        { href: "n.xhtml", fragment: null, title: "Endnotes" },
      ],
      [
        { href: "t.xhtml", markup: page(words(80)) },
        { href: "p.xhtml", markup: page("Part One") },
        { href: "c.xhtml", markup: page(words(80)) },
        { href: "n.xhtml", markup: page(words(500)) },
      ],
    );
    expect(out.map((c) => c.isBody)).toEqual([false, false, true, false]);
  });

  it("keeps a part heading that shares its chapter's place as a chapter with no text", () => {
    const out = outlineChapters(
      [
        { href: "c.xhtml", fragment: null, title: "Part One" },
        { href: "c.xhtml", fragment: "ch1", title: "Chapter 1" },
      ],
      [{ href: "c.xhtml", markup: page(`<h1 id="ch1">Chapter 1</h1><p>${words(90)}</p>`) }],
    );
    expect(out[0]).toMatchObject({ title: "Part One", isBody: false, spans: [] });
    expect(out[1].spans).toEqual([{ href: "c.xhtml", from: 0, to: 1, weight: 1 }]);
  });

  it("drops a repeated entry and one that names a file outside the reading order", () => {
    const out = outlineChapters(
      [
        { href: "c.xhtml", fragment: null, title: "Chapter 1" },
        { href: "c.xhtml", fragment: null, title: "Chapter 1 again" },
        { href: "gone.xhtml", fragment: null, title: "Gone" },
      ],
      [{ href: "c.xhtml", markup: page(words(60)) }],
    );
    expect(out.map((c) => c.title)).toEqual(["Chapter 1"]);
  });
});

describe("chapterAt", () => {
  const chapters = outlineChapters(
    [
      { href: "c1.xhtml", fragment: null, title: "1" },
      { href: "c2.xhtml", fragment: "two", title: "2" },
    ],
    [
      { href: "c1.xhtml", markup: page(words(300)) },
      {
        href: "c2.xhtml",
        markup: page(`<p>${words(100)}</p><h2 id="two">2</h2><p>${words(100)}</p>`),
      },
    ],
  );

  it("places a position by its file and progression, and says how far through the chapter it is", () => {
    expect(chapterAt(chapters, "c1.xhtml", 0.5)).toMatchObject({ chapter: { title: "1" } });
    expect(chapterAt(chapters, "c1.xhtml", 0.5)!.through).toBeCloseTo(0.375, 2);
    // The top of the second file is still chapter 1: its anchor is half way down.
    expect(chapterAt(chapters, "c2.xhtml", 0.2)).toMatchObject({ chapter: { title: "1" } });
    expect(chapterAt(chapters, "c2.xhtml", 0.2)!.through).toBeCloseTo(0.85, 1);
    expect(chapterAt(chapters, "c2.xhtml", 0.75)).toMatchObject({ chapter: { title: "2" } });
    expect(chapterAt(chapters, "c2.xhtml", 1)).toMatchObject({
      chapter: { title: "2" },
      through: 1,
    });
  });

  it("answers null for a file in no chapter", () => {
    expect(chapterAt(chapters, "other.xhtml", 0.1)).toBeNull();
  });
});

describe("archiveHref", () => {
  it("reduces a locator's href to the archive path", () => {
    expect(archiveHref("/OEBPS/ch%201.xhtml#p3")).toBe("OEBPS/ch 1.xhtml");
    expect(archiveHref("https://foxing.app/reader-assets/emma/epub/text/c1.xhtml", "emma")).toBe(
      "epub/text/c1.xhtml",
    );
    expect(archiveHref("epub/text/c1.xhtml")).toBe("epub/text/c1.xhtml");
  });
});
