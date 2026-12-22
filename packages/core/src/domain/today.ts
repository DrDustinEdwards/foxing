// Today for one seat, worked out from the read's chapters and the reader's record of them. Pure: the clock comes in.
import type { SeatChapter } from "../repositories/today";

/** A chapter counts toward the streak when it was finished within this long of opening. */
const STREAK_WINDOW_MS = 48 * 60 * 60 * 1000;

const at = (d: Date | null) => (d ? d.getTime() : null);

export const isOpen = (c: SeatChapter, selfPaced: boolean, nowMs: number): boolean =>
  selfPaced || (c.opensAt !== null && c.opensAt.getTime() <= nowMs);

/**
 * Chapters in a row finished within 48 hours of opening, counted from the newest open chapter backward. The newest one does not
 * break the streak while its 48 hours are still running. A pause moves unopened chapters only, so it breaks nothing.
 */
export function readStreak(open: SeatChapter[], nowMs: number): number {
  let streak = 0;
  for (let i = open.length - 1; i >= 0; i--) {
    const opened = at(open[i].opensAt) ?? 0;
    const finished = at(open[i].finishedAt);
    if (finished !== null && finished - opened <= STREAK_WINDOW_MS) streak++;
    else if (i === open.length - 1 && finished === null && nowMs - opened <= STREAK_WINDOW_MS)
      continue;
    else break;
  }
  return streak;
}

export type SeatToday = {
  /** The newest open chapter; the first unfinished one when self-paced. */
  chapter: SeatChapter | null;
  /** The first open chapter not finished, when the reader is behind. */
  continueWith: SeatChapter | null;
  behind: number;
  nextOpensAt: number | null;
  chaptersFinished: number;
  chapterCount: number;
  streak: number | null;
};

/** `chapters` are one seat's, in the read's order. */
export function seatToday(chapters: SeatChapter[], selfPaced: boolean, nowMs: number): SeatToday {
  const open = chapters.filter((c) => isOpen(c, selfPaced, nowMs));
  const unfinished = open.filter((c) => !c.finishedAt);
  const chapter = selfPaced ? (unfinished[0] ?? null) : (open.at(-1) ?? null);
  const firstUnfinished = unfinished[0] ?? null;
  const upcoming = chapters
    .map((c) => at(c.opensAt))
    .filter((t): t is number => t !== null && t > nowMs);
  return {
    chapter,
    continueWith: firstUnfinished && firstUnfinished !== chapter ? firstUnfinished : null,
    // Self-paced has no schedule to be behind.
    behind: selfPaced ? 0 : unfinished.filter((c) => c !== chapter).length,
    nextOpensAt: selfPaced || upcoming.length === 0 ? null : Math.min(...upcoming),
    chaptersFinished: chapters.filter((c) => c.finishedAt).length,
    chapterCount: chapters.length,
    streak: selfPaced ? null : readStreak(open, nowMs),
  };
}
