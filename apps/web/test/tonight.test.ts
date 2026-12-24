import { describe, expect, it } from "vitest";
import { chapterAt } from "../app/components/reader/chapter-left";
import { chapterPlace, minutesFrom, timeLeft } from "../app/lib/tonight";

const chapters = [
  { id: "a", minutes: 10 },
  { id: "b", minutes: 30 },
  { id: "c", minutes: 60 },
];

describe("tonight's chapter", () => {
  it("is the first one not finished, unless another is asked for", () => {
    expect(chapterPlace(chapters, new Set(["a"]), 0)).toEqual({ index: 1, read: 1 });
    expect(chapterPlace(chapters, new Set(["a"]), 0, "c")).toEqual({ index: 2, read: 1 });
  });

  it("falls back to the share of the book read, by time, when no chapter is marked", () => {
    expect(chapterPlace(chapters, new Set(), 50)).toEqual({ index: 2, read: 2 });
  });

  it("stays on the last chapter once all are finished", () => {
    expect(chapterPlace(chapters, new Set(["a", "b", "c"]), 100)).toEqual({ index: 2, read: 3 });
  });

  it("counts minutes only where every chapter has them", () => {
    expect(minutesFrom(chapters, 1)).toBe(90);
    expect(minutesFrom([...chapters, { id: "d", minutes: null }], 1)).toBeNull();
    expect(timeLeft(1)).toBe("About 1 minute left");
    expect(timeLeft(240)).toBe("About 4 hours left");
  });
});

describe("the chapter on the reader's screen", () => {
  const row = (id: string, href: string) => ({ id, href, title: id, minutes: 5 });

  it("is found by its file", () => {
    const rows = [row("a", "text/one.xhtml"), row("b", "text/two.xhtml")];
    expect(chapterAt(rows, "https://foxing.app/x/text/two.xhtml")).toBe(1);
  });

  it("is none where one file holds several chapters", () => {
    const rows = [row("a", "text/all.xhtml#a"), row("b", "text/all.xhtml#b")];
    expect(chapterAt(rows, "text/all.xhtml")).toBe(-1);
  });
});
