import type * as W from "@foxing/types";
import { describe, expect, it } from "vitest";
import { bodyChapters, chapterAt, chaptersRead, minutesOf, readingTime } from "../lib/chapters";

const chapter = (title: string, minutes: number | null, isBody = true): W.BookChapter => ({
  id: title,
  title,
  href: "c.xhtml",
  fragment: null,
  startProgression: 0,
  isBody,
  minutes,
  status: "ready",
  contentVersion: 1,
});

const book = [chapter("I", 10), chapter("II", 30), chapter("III", 60)];

describe("a book's reading time", () => {
  it("counts the body alone", () => {
    const list = { chapters: [chapter("Title page", 1, false), ...book] } as W.BookChapters;
    expect(bodyChapters(list)).toEqual(book);
    expect(minutesOf(book)).toBe(100);
  });

  it("finds how many chapters are behind a place in the book", () => {
    expect(chaptersRead(book, 0)).toBe(0);
    expect(chaptersRead(book, 10)).toBe(1);
    expect(chaptersRead(book, 39)).toBe(1);
    expect(chaptersRead(book, 100)).toBe(3);
  });

  it("falls back to the count of chapters for a book with no text", () => {
    expect(chaptersRead([chapter("I", null), chapter("II", null)], 50)).toBe(1);
  });

  it("finds the chapter the page is in, and how far through it", () => {
    const half = [chapter("I", 10), { ...chapter("II", 30), startProgression: 0.5 }];
    expect(chapterAt(half, "c.xhtml", 0.25)).toEqual({ chapter: half[0], through: 0.5 });
    expect(chapterAt(half, "c.xhtml", 0.75)).toEqual({ chapter: half[1], through: 0.5 });
    expect(chapterAt(half, "other.xhtml", 0)).toBeNull();
  });

  it("says a long book in hours and a short one in minutes", () => {
    expect(readingTime(1)).toBe("1 minute");
    expect(readingTime(59)).toBe("59 minutes");
    expect(readingTime(66)).toBe("about 1 hour");
    expect(readingTime(89)).toBe("about 1½ hours");
    expect(readingTime(120)).toBe("about 2 hours");
    expect(readingTime(150)).toBe("about 2½ hours");
    expect(readingTime(170)).toBe("about 3 hours");
    expect(readingTime(240)).toBe("about 4 hours");
  });
});
