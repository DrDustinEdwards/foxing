import { describe, expect, it } from "vitest";
import type * as W from "@foxing/types";
import { chapterStart } from "../lib/chapter-start";

const chapter = (id: string, href: string | null, startProgression = 0): W.BookChapter => ({
  id,
  title: `Chapter ${id}`,
  href,
  fragment: null,
  startProgression,
  isBody: true,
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

  it("answers null for a chapter that is not in the book or has no text", () => {
    expect(chapterStart(chapters, "z", null)).toBeNull();
    expect(chapterStart([chapter("a", null)], "a", null)).toBeNull();
  });
});
