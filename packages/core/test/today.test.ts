// Today for one seat and the daily message's wording, both pure.
import { describe, expect, it } from "vitest";
import { composeDaily } from "../src/domain/daily-message";
import { readStreak, seatToday } from "../src/domain/today";
import type { SeatChapter, SeatRead } from "../src/repositories/today";

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 0, 20, 12, 0, 0);

/** A chapter that opened `openedHoursAgo` (negative: opens later), finished `finishedAfterHours` after opening. */
function chapter(position: number, openedHoursAgo: number | null, finishedAfterHours?: number) {
  const opensAt = openedHoursAgo === null ? null : new Date(NOW - openedHoursAgo * HOUR);
  return {
    userId: "u",
    readId: "r",
    chapterId: `c${position}`,
    title: `Chapter ${position}`,
    position,
    opensAt,
    hasIntro: false,
    reachedAt: null,
    finishedAt:
      finishedAfterHours === undefined
        ? null
        : new Date((opensAt?.getTime() ?? NOW - HOUR) + finishedAfterHours * HOUR),
    revealedAt: null,
  } satisfies SeatChapter;
}

describe("readStreak", () => {
  it("counts chapters in a row finished within 48 hours of opening, newest backward", () => {
    expect(readStreak([chapter(1, 96, 2), chapter(2, 72, 47), chapter(3, 24, 1)], NOW)).toBe(3);
  });
  it("stops at a chapter finished late or never", () => {
    expect(readStreak([chapter(1, 200, 1), chapter(2, 150, 49), chapter(3, 100, 1)], NOW)).toBe(1);
    expect(readStreak([chapter(1, 200, 1), chapter(2, 150), chapter(3, 100, 1)], NOW)).toBe(1);
  });
  it("is not broken by today's chapter while its 48 hours are running, and is once they pass", () => {
    expect(readStreak([chapter(1, 72, 1), chapter(2, 30)], NOW)).toBe(1);
    expect(readStreak([chapter(1, 100, 1), chapter(2, 49)], NOW)).toBe(0);
  });
});

describe("seatToday", () => {
  it("gives the newest open chapter, where to continue when behind, and what opens next", () => {
    const t = seatToday(
      [chapter(1, 72, 1), chapter(2, 48), chapter(3, 24), chapter(4, 0), chapter(5, -24)],
      false,
      NOW,
    );
    expect(t.chapter?.chapterId).toBe("c4");
    expect(t.continueWith?.chapterId).toBe("c2");
    expect(t.behind).toBe(2);
    expect(t.nextOpensAt).toBe(NOW + 24 * HOUR);
    expect([t.chaptersFinished, t.chapterCount]).toEqual([1, 5]);
  });
  it("has no chapter before the read starts and none to continue when caught up", () => {
    expect(seatToday([chapter(1, -5)], false, NOW)).toMatchObject({
      chapter: null,
      continueWith: null,
      behind: 0,
      streak: 0,
    });
    const caughtUp = seatToday([chapter(1, 30, 1), chapter(2, 3, 1)], false, NOW);
    expect(caughtUp).toMatchObject({ continueWith: null, behind: 0, streak: 2 });
    expect(caughtUp.chapter?.chapterId).toBe("c2");
  });
  it("self-paced: every chapter is open, the first unfinished is today's, and there is no streak", () => {
    const t = seatToday([chapter(1, null, 0), chapter(2, null), chapter(3, null)], true, NOW);
    expect(t.chapter?.chapterId).toBe("c2");
    expect(t).toMatchObject({ continueWith: null, behind: 0, streak: null, nextOpensAt: null });
  });
});

describe("composeDaily", () => {
  const read = (id: string, title: string) => ({ readId: id, title }) as SeatRead;
  const none = { opened: [], noted: [], changed: [], starting: [] };
  it("says nothing when there is nothing", () => {
    expect(composeDaily(none)).toBeNull();
  });
  it("names the one chapter that opened and where a tap goes", () => {
    const emma = read("r1", "Emma in March");
    expect(composeDaily({ ...none, opened: [{ read: emma, chapter: chapter(3, 1) }] })).toEqual({
      type: "chapter_open",
      title: "Today in Emma in March: Chapter 3",
      body: null,
      data: { readId: "r1", chapterId: "c3" },
    });
  });
  it("lists several chapters across reads in one message, with notes and changes folded in", () => {
    const a = read("r1", "Emma");
    const b = read("r2", "Dracula");
    const message = composeDaily({
      opened: [
        { read: a, chapter: chapter(3, 1) },
        { read: b, chapter: chapter(7, 2) },
      ],
      noted: [a],
      changed: [b],
      starting: [],
    });
    expect(message?.title).toBe("2 chapters are open in your reads");
    expect(message?.body).toBe(
      "Emma: Chapter 3\nDracula: Chapter 7\nNew notes from the leader in Emma.\nThe schedule changed in Dracula.",
    );
  });
  it("without a new chapter, leads with what there is", () => {
    const a = read("r1", "Emma");
    expect(composeDaily({ ...none, starting: [a] })).toMatchObject({
      type: "read_starting",
      title: "Emma starts within a day.",
      data: { readId: "r1" },
    });
    const dune = read("r2", "Dune");
    expect(composeDaily({ ...none, noted: [a], starting: [dune, read("r3", "Ulysses")] })).toEqual({
      type: "read_starting",
      title: "Dune and Ulysses start within a day.",
      body: "New notes from the leader in Emma.",
      data: { readId: "r2" },
    });
    expect(composeDaily({ ...none, noted: [a] })?.type).toBe("leader_note");
    expect(composeDaily({ ...none, changed: [a] })?.type).toBe("read_changed");
  });
});
