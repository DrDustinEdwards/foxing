import type { TodayRead } from "@foxing/types";
import { describe, expect, it } from "vitest";
import { chapterAt } from "../app/components/reader/chapter-left";
import { chapterPlace, minutesFrom, seatPlace, timeLeft } from "../app/lib/tonight";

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
    expect(timeLeft(1)).toBe("1 minute left");
    expect(timeLeft(240)).toBe("About 4 hours left");
  });
});

describe("a seat in a read tonight", () => {
  const item = (chapterId: string, finishedAt: number | null) =>
    ({ chapterId, finishedAt }) as TodayRead["chapter"];

  it("reads what is behind first, up to the newest open chapter", () => {
    const t = { continueWith: item("a", null), chapter: item("c", null), streak: 0 };
    expect(seatPlace(t)).toEqual({ nextId: "a", caughtUp: false, lastOpenId: "c" });
  });

  it("has nothing to read once the newest open chapter is finished, or before the first opens", () => {
    const done = { continueWith: null, chapter: item("b", 1), streak: 2 };
    expect(seatPlace(done)).toEqual({ nextId: "b", caughtUp: true, lastOpenId: "b" });
    const early = { continueWith: null, chapter: null, streak: 0 };
    expect(seatPlace(early)).toMatchObject({ nextId: null, caughtUp: true });
  });

  it("has every chapter open at the reader's own pace", () => {
    const t = { continueWith: null, chapter: item("b", null), streak: null };
    expect(seatPlace(t)).toEqual({ nextId: "b", caughtUp: false, lastOpenId: null });
  });
});

describe("the chapter on the reader's screen", () => {
  const row = (id: string, href: string) => ({ id, href, title: id, minutes: 5 });

  it("is found by its file", () => {
    const rows = [row("a", "text/one.xhtml"), row("b", "text/two.xhtml")];
    expect(chapterAt(rows, "https://foxing.app/x/text/two.xhtml")).toBe(1);
  });

  it("tells two files of one name apart by their folders", () => {
    const rows = [row("a", "part1/intro.xhtml"), row("b", "part2/intro.xhtml")];
    expect(chapterAt(rows, "https://foxing.app/x/part2/intro.xhtml")).toBe(1);
    const nested = [row("a", "intro.xhtml"), row("b", "part2/intro.xhtml")];
    expect(chapterAt(nested, "https://foxing.app/x/part2/intro.xhtml")).toBe(1);
  });

  it("is none where one file holds several chapters", () => {
    const rows = [row("a", "text/all.xhtml#a"), row("b", "text/all.xhtml#b")];
    expect(chapterAt(rows, "text/all.xhtml")).toBe(-1);
  });
});
