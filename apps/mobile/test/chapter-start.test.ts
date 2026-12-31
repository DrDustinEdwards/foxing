import { describe, expect, it } from "vitest";
import type * as W from "@foxing/types";
import { chapterStart, readerHref, readerPath, readFor } from "../lib/chapter-start";

const chapter = (id: string, href: string | null, startProgression = 0): W.BookChapter => ({
  id,
  title: `Chapter ${id}`,
  href,
  fragment: null,
  startProgression,
  isBody: true,
  minutes: 9,
  status: "ready",
  contentVersion: 1,
});
// Two chapters share one file; the third has its own.
const chapters = [
  chapter("a", "text/one.xhtml"),
  chapter("b", "text/one.xhtml", 0.5),
  chapter("c", "text/two.xhtml"),
];
const at = (href: string, progression: number) => ({ href, locations: { progression } });

describe("chapterStart", () => {
  it("opens at the chapter's first line when the saved place is in another chapter", () => {
    expect(chapterStart(chapters, "b", at("text/two.xhtml", 0.2))).toEqual({
      href: "text/one.xhtml",
      type: "application/xhtml+xml",
      title: "Chapter b",
      locations: { progression: 0.5 },
    });
    expect(chapterStart(chapters, "a", at("text/one.xhtml", 0.7))?.locations).toEqual({
      progression: 0,
    });
    expect(chapterStart(chapters, "c", null)?.href).toBe("text/two.xhtml");
  });

  it("keeps the saved place when it is already inside the chapter", () => {
    const saved = at("/text/one.xhtml", 0.7);
    expect(chapterStart(chapters, "b", saved)).toBe(saved);
    const first = at("text/one.xhtml", 0.49);
    expect(chapterStart(chapters, "a", first)).toBe(first);
  });

  it("matches a file name whatever way it is encoded, and hands the reader an encoded one", () => {
    const spaced = [chapter("a", "text/Chapter 1.xhtml")];
    const saved = at("text/Chapter%201.xhtml", 0.3);
    expect(chapterStart(spaced, "a", saved)).toBe(saved);
    expect(chapterStart(spaced, "a", null)?.href).toBe("text/Chapter%201.xhtml");
  });

  it("answers null for a chapter that is not in the book or has no text", () => {
    expect(chapterStart(chapters, "z", null)).toBeNull();
    expect(chapterStart([chapter("a", null)], "a", null)).toBeNull();
  });
});

describe("readerPath", () => {
  const record = (
    chapterId: string,
    reachedAt: number | null,
    finishedAt: number | null = null,
  ) => ({
    chapterId,
    reachedAt,
    finishedAt,
    revealedAt: null,
  });

  it("opens at the saved place only for the chapter the reader is in now", () => {
    expect(readerPath("b1", "r1", record("c2", 5), [record("c3", null)])).toBe(
      "/reader/b1?read=r1",
    );
    // Not reached yet, finished, or left behind for a later chapter: its first line.
    expect(readerPath("b1", "r1", record("c2", null))).toBe("/reader/b1?chapter=c2&read=r1");
    expect(readerPath("b1", "r1", record("c2", 5, 9))).toBe("/reader/b1?chapter=c2&read=r1");
    expect(readerPath("b1", "r1", record("c2", 5), [record("c3", 8)])).toBe(
      "/reader/b1?chapter=c2&read=r1",
    );
  });
});

describe("the read a book is opened in", () => {
  const seats = [{ id: "r1" }, { id: "r2" }];

  it("is the one the link names, when the reader holds a seat in it", () => {
    expect(readFor(seats, "r2")?.id).toBe("r2");
    expect(readFor(seats, "gone")?.id).toBe("r1");
    expect(readFor(seats)?.id).toBe("r1");
    expect(readFor([], "r2")).toBeNull();
    expect(readerHref("b1")).toBe("/reader/b1");
  });
});
