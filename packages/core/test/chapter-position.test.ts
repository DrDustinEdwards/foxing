import { describe, expect, it } from "vitest";
import { chapterAt, chapterByTitle, chapterSpans, joinSpans } from "../src/domain/chapter-position";

const chapter = (id: string, href: string | null, startProgression = 0, isBody = true) => ({
  id,
  title: id,
  href,
  startProgression,
  isBody,
});
const at = (href: string, progression?: number) => ({
  href,
  type: "application/xhtml+xml",
  locations: { progression, totalProgression: 0.99, position: 999 },
});

type Start = ReturnType<typeof chapter>;
/** The chapters with the pieces they cover, every file 1,000 characters long unless `lengths` says otherwise. */
const spanned = (
  chapters: Start[],
  readingOrder: string[],
  lengths = readingOrder.map(() => 1000),
) => {
  const spans = chapterSpans(chapters, readingOrder, lengths);
  return chapters.map((c, i) => ({ ...c, spans: spans[i] }));
};

// Two chapters in a, the second running on through b into the start of c; a part heading in d; é holds the last.
const order = ["cover.xhtml", "a.xhtml", "b.xhtml", "c.xhtml", "d.xhtml", "T/é 1.xhtml"];
const starts = [
  chapter("one", "a.xhtml"),
  chapter("two", "a.xhtml", 0.4),
  chapter("three", "c.xhtml", 0.2),
  chapter("part", "d.xhtml", 0, false),
  chapter("four", "T/é 1.xhtml"),
];
const book = spanned(starts, order);
const idAt = (href: string, progression?: number) =>
  chapterAt(book, at(href, progression))?.chapter.id;

describe("chapterAt", () => {
  it("takes the last chapter of the file that starts at or before the position", () => {
    expect([idAt("a.xhtml", 0), idAt("a.xhtml", 0.39), idAt("a.xhtml", 0.4)]).toEqual([
      "one",
      "one",
      "two",
    ]);
    expect(idAt("a.xhtml")).toBe("one"); // no progression is the file's start
  });

  it("gives a file no chapter starts in, or its text before one, to the chapter before", () => {
    expect([idAt("b.xhtml", 0.9), idAt("c.xhtml", 0.1), idAt("c.xhtml", 0.2)]).toEqual([
      "two",
      "two",
      "three",
    ]);
  });

  it("answers the same for the web's plain name and the phone's encoded one", () => {
    for (const href of ["T/é 1.xhtml", "T/%C3%A9%201.xhtml", "/T/e%CC%81%201.xhtml#x"])
      expect(idAt(href, 0.5)).toBe("four");
    const percent = spanned([chapter("x", "100%.xhtml")], ["100%.xhtml"]);
    for (const href of ["100%.xhtml", "100%25.xhtml"])
      expect(chapterAt(percent, at(href))?.chapter.id).toBe("x");
  });

  it("is null before the first chapter, in an unknown file and for a listing", () => {
    expect(chapterAt(book, at("cover.xhtml", 1))).toBeNull();
    expect(chapterAt(book, at("gone.xhtml", 0.5))).toBeNull();
    expect(chapterAt(spanned([chapter("x", null)], []), at("a.xhtml"))).toBeNull();
    expect(chapterAt([{ spans: null }], at("a.xhtml"))).toBeNull();
  });

  it("finds a chapter in a file outside the reading order", () => {
    const withNotes = spanned([...starts, chapter("notes", "n.xhtml")], order);
    expect(chapterAt(withNotes, at("n.xhtml", 0.5))?.chapter.id).toBe("notes");
    expect(chapterAt(withNotes, at("T/é 1.xhtml", 0.5))?.chapter.id).toBe("four");
  });
});

describe("how far through its chapter a position is", () => {
  const through = (href: string, progression: number) =>
    chapterAt(book, at(href, progression))!.through;

  it("measures a chapter inside one file by its own span", () => {
    expect(through("a.xhtml", 0.2)).toBeCloseTo(0.5);
    expect(through("a.xhtml", 0.38)).toBeCloseTo(0.95);
    expect(through("T/é 1.xhtml", 1)).toBe(1);
  });

  it("measures a chapter over several files by the length of their text", () => {
    // Chapter two: 600 characters of a, all of b, 200 of c.
    expect(through("a.xhtml", 1)).toBeCloseTo(600 / 1800);
    expect(through("b.xhtml", 0.5)).toBeCloseTo(1100 / 1800);
    expect(through("c.xhtml", 0.1)).toBeCloseTo(1700 / 1800);
    // A long file counts for more than a short one.
    const uneven = spanned([chapter("x", "a.xhtml")], ["a.xhtml", "b.xhtml"], [9000, 1000]);
    expect(chapterAt(uneven, at("b.xhtml", 0))!.through).toBeCloseTo(0.9);
  });

  it("counts pieces when a chapter has no text to measure", () => {
    const pictures = spanned([chapter("x", "a.xhtml")], ["a.xhtml", "b.xhtml"], [0, 0]);
    expect(chapterAt(pictures, at("a.xhtml", 0.5))!.through).toBe(0.5);
    expect(chapterAt(pictures, at("b.xhtml", 0.5))!.through).toBe(1);
  });
});

describe("joinSpans", () => {
  it("makes two neighbours' pieces one chapter's, joining the pieces that meet in a file", () => {
    const [one, two] = book;
    expect(joinSpans(one.spans, two.spans)).toEqual([
      { href: "a.xhtml", from: 0, to: 1, weight: 1000 },
      { href: "b.xhtml", from: 0, to: 1, weight: 1000 },
      { href: "c.xhtml", from: 0, to: 0.2, weight: 200 },
    ]);
  });
});

describe("chapterByTitle", () => {
  const list = ["Chapter 1", "Ch. 2: The Sea", "Anna", "Anna", "Chapter"].map((title) => ({
    title,
  }));
  it("ignores case, punctuation and the word chapter, and refuses a tie", () => {
    expect(chapterByTitle(list, "ch.1")).toBe(list[0]);
    expect(chapterByTitle(list, "CHAPTER 2 - the sea")).toBe(list[1]);
    for (const title of ["anna", "chapter", "Chapter 9", ""])
      expect(chapterByTitle(list, title)).toBeNull();
  });
});
