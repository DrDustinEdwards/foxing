import { readingTime } from "@foxing/client/read-words";
import type { TodayRead } from "@foxing/types";

/** One chapter as the bars and the minutes need it. */
export interface Bar {
  id: string;
  minutes: number | null;
}

/**
 * Which chapter a reader is on: the one asked for, else the first they have not finished. A reader whose place was
 * saved before chapters were marked has no finished ones, so their share of the book stands in, by reading time.
 * Returns the index of that chapter and how many come before it as read; the last chapter once all are.
 */
export function chapterPlace(
  chapters: readonly Bar[],
  finished: ReadonlySet<string>,
  progressPct: number,
  nextId?: string,
): { index: number; read: number } {
  const last = Math.max(0, chapters.length - 1);
  const marked = chapters.filter((c) => finished.has(c.id)).length;
  const asked = nextId ? chapters.findIndex((c) => c.id === nextId) : -1;
  const open = chapters.findIndex((c) => !finished.has(c.id));
  let index = asked >= 0 ? asked : open >= 0 ? open : last;
  if (asked < 0 && marked === 0 && progressPct > 0) {
    const total = chapters.reduce((sum, c) => sum + (c.minutes ?? 1), 0);
    let passed = 0;
    index = chapters.findIndex((c) => {
      passed += c.minutes ?? 1;
      return passed / total > progressPct / 100;
    });
    if (index < 0) index = last;
    return { index, read: index };
  }
  return { index, read: marked };
}

/** Minutes for `count` chapters from `from`; null when Foxing has no text to count. */
export function minutesFrom(chapters: readonly Bar[], from: number, count = chapters.length) {
  const some = chapters.slice(from, from + count);
  return some.some((c) => c.minutes === null) || some.length === 0
    ? null
    : some.reduce((sum, c) => sum + (c.minutes ?? 0), 0);
}

/** "11 minutes left", "About 4 hours left". */
export function timeLeft(minutes: number): string {
  const time = readingTime(minutes);
  return `${time.charAt(0).toUpperCase()}${time.slice(1)} left`;
}

/**
 * Where a seat in a read stands tonight: the chapter to open, whether nothing is left to read until another opens, and the last
 * chapter open to it. A self-paced read, which has no streak, has every chapter open.
 */
export function seatPlace(t: Pick<TodayRead, "chapter" | "continueWith" | "streak">) {
  const next = t.continueWith ?? t.chapter;
  return {
    nextId: next?.chapterId ?? null,
    caughtUp: !next || next.finishedAt !== null,
    lastOpenId: t.streak === null ? null : (t.chapter?.chapterId ?? null),
  };
}
