import { describe, expect, it } from "vitest";
import { chapterAt, chapterByTitle, chaptersReached } from "../src/domain/chapter-position";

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

// Two chapters in a, the second running on through b into the start of c; a part heading in d; é holds the last.
const book = {
  readingOrder: ["cover.xhtml", "a.xhtml", "b.xhtml", "c.xhtml", "d.xhtml", "T/é 1.xhtml"],
  chapters: [
    chapter("one", "a.xhtml"),
    chapter("two", "a.xhtml", 0.4),
    chapter("three", "c.xhtml", 0.2),
    chapter("part", "d.xhtml", 0, false),
    chapter("four", "T/é 1.xhtml"),
  ],
};
const idAt = (href: string, progression?: number) => chapterAt(book, at(href, progression))?.id;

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
    const percent = { readingOrder: ["100%.xhtml"], chapters: [chapter("x", "100%.xhtml")] };
    for (const href of ["100%.xhtml", "100%25.xhtml"])
      expect(chapterAt(percent, at(href))?.id).toBe("x");
  });

  it("is null before the first chapter, in an unknown file and for a listing", () => {
    expect(chapterAt(book, at("cover.xhtml", 1))).toBeNull();
    expect(chapterAt(book, at("gone.xhtml", 0.5))).toBeNull();
    expect(
      chapterAt({ readingOrder: [], chapters: [chapter("x", null)] }, at("a.xhtml")),
    ).toBeNull();
  });

  it("finds a chapter in a file outside the reading order", () => {
    const withNotes = { ...book, chapters: [...book.chapters, chapter("notes", "n.xhtml")] };
    expect(chapterAt(withNotes, at("n.xhtml", 0.5))?.id).toBe("notes");
  });
});

describe("chaptersReached", () => {
  const reach = (href: string, progression: number, ...reached: string[]) => {
    const r = chaptersReached(book, at(href, progression), new Set(reached));
    return [r.reached.map((c) => c.id), r.finished.map((c) => c.id)];
  };

  it("reaches only the chapter the position is in, so a jump finishes nothing", () => {
    expect(reach("T/é 1.xhtml", 0.1)).toEqual([["four"], []]);
    expect(reach("T/é 1.xhtml", 0.1, "one")).toEqual([["four"], []]);
  });

  it("finishes a chapter at 95 percent of its own span", () => {
    expect(reach("a.xhtml", 0.37)).toEqual([["one"], []]);
    expect(reach("a.xhtml", 0.385)).toEqual([["one"], ["one"]]);
    expect(reach("T/é 1.xhtml", 0.95)).toEqual([["four"], ["four"]]);
  });

  it("measures a chapter over several files in its last one", () => {
    expect(reach("a.xhtml", 1)).toEqual([["two"], []]);
    expect(reach("b.xhtml", 1)).toEqual([["two"], []]);
    expect(reach("c.xhtml", 0.195)).toEqual([["two"], ["two"]]);
    expect(reach("c.xhtml", 0.97)).toEqual([["three"], ["three"]]);
  });

  it("finishes the chapter before when it was already reached, past a part heading", () => {
    expect(reach("a.xhtml", 0.5, "one")).toEqual([["two"], ["one"]]);
    expect(reach("T/é 1.xhtml", 0, "three")).toEqual([["four"], ["three"]]);
    expect(reach("T/é 1.xhtml", 0, "two", "three", "part")).toEqual([["four"], ["three", "part"]]);
  });

  it("records nothing before the first chapter", () => {
    expect(reach("cover.xhtml", 1)).toEqual([[], []]);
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
