// A reader's stats in words for the phone, as the website says them. The website keeps its own: sharing them puts its stats demo over
// the page-weight budget.
import { formatCount, plural } from "@drdustinedwards/site-helpers/text";
import type { ReadingStats } from "@foxing/types";
import { MONTH_NAMES } from "./months";

type StatTile = [label: string, value: string];

const counted = (n: number, one: string) => plural(n, one, undefined, { grouped: true });

const tile = (label: string, value: number): StatTile => [label, formatCount(value)];

export const statsTiles = ({ streak, year, finishedThisYear }: ReadingStats): StatTile[] => [
  ["current streak", counted(streak.currentStreak, "day")],
  ["longest streak", counted(streak.longestStreak, "day")],
  tile("books finished, all time", streak.totalBooksFinished),
  tile(`finished in ${year}`, finishedThisYear),
  tile("pages read", streak.totalPagesRead),
  tile("highlights", streak.totalHighlights),
  tile("notes", streak.totalNotes),
  tile("words looked up", streak.totalWordsLookedUp),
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
    display: `${formatCount(progress)} / ${formatCount(goal.target)}`,
    spoken: `${formatCount(progress)} of ${of} finished this ${goal.periodType}`,
  };
}

export const NO_GOALS = "No goals set.";
