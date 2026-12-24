// A reader's stats in words, the same on the phone and the web.
import type { ReadingStats, Streak } from "@foxing/types";
import { MONTH_NAMES } from "./months";

type StatTile = [label: string, value: string];

/** en-US on every device, so the server and the browser write the same text. */
const grouped = (n: number) => n.toLocaleString("en-US");
const counted = (n: number, one: string) => `${grouped(n)} ${n === 1 ? one : `${one}s`}`;

const finishing = (streak: Streak): StatTile[] => [
  ["current streak", counted(streak.currentStreak, "day")],
  ["longest streak", counted(streak.longestStreak, "day")],
  ["books finished, all time", grouped(streak.totalBooksFinished)],
];
const highlights = (streak: Streak): StatTile => ["highlights", grouped(streak.totalHighlights)];

export const streakTiles = (streak: Streak): StatTile[] => [
  ...finishing(streak),
  highlights(streak),
];

export const statsTiles = ({ streak, year, finishedThisYear }: ReadingStats): StatTile[] => [
  ...finishing(streak),
  [`finished in ${year}`, grouped(finishedThisYear)],
  ["pages read", grouped(streak.totalPagesRead)],
  highlights(streak),
  ["words looked up", grouped(streak.totalWordsLookedUp)],
];

/** The chart of books finished each month: its title, and what it shows for a reader who cannot see it. */
export function monthsWords(monthly: number[], year: number) {
  const total = monthly.reduce((a, b) => a + b, 0);
  const top = monthly.indexOf(Math.max(...monthly));
  return {
    title: `Books finished per month, ${year}`,
    alt: `${counted(total, "book")} finished in ${year}, the most in ${MONTH_NAMES[top]} (${monthly[top]}).`,
  };
}

/** The same for the chart of the year's genres, most read first; there is at least one. */
export function genresWords(genres: ReadingStats["genres"], year: number) {
  const [top] = genres;
  return {
    title: `Top genres, ${year}`,
    alt: `${top.name} led ${year} with ${counted(top.value, "book")}, of the ${genres.length} most-read genres.`,
    notes: "A book counts once for each of its subjects.",
  };
}

export function goalWords(goal: { target: number; periodType: string }, progress: number) {
  const of = counted(goal.target, "book");
  return {
    label: `${of} this ${goal.periodType}`,
    display: `${grouped(progress)} / ${grouped(goal.target)}`,
    spoken: `${grouped(progress)} of ${of} finished this ${goal.periodType}`,
  };
}

export const NO_GOALS = "No goals set.";
