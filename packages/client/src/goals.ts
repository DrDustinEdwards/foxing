// Shared reading-goal helpers. The ISO-week math mirrors core periodRange (weeks start Monday; week 1 holds the year's first Thursday) so client
// and progress query agree on which finishes count.
import type { Goal, GoalWithProgress } from "@foxing/types";
import { MONTH_NAMES } from "./months";
import { count } from "./read-words";

/** The ISO week (weeks start Monday; week 1 holds the year's first Thursday) and the year it belongs to, which is not
 *  the calendar year near New Year: 31 Dec 2029 is week 1 of 2030. Reads the date's local fields, the reader's own day. */
export function isoWeek(d: Date): { year: number; week: number } {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7) + 3); // the Thursday of this week
  const year = date.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(year, 0, 4));
  firstThursday.setUTCDate(firstThursday.getUTCDate() - ((firstThursday.getUTCDay() + 6) % 7) + 3);
  return {
    year,
    week: 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 86_400_000)),
  };
}

type GoalPeriod = { periodType: string; year: number; month?: number | null; week?: number | null };

/** The period fields a new goal of this type gets for `now`: the ISO week-year for a week, the calendar year otherwise. */
export function currentGoalPeriod(
  periodType: "year" | "month" | "week",
  now: Date,
): { year: number; month?: number; week?: number } {
  if (periodType === "week") return isoWeek(now);
  if (periodType === "month") return { year: now.getFullYear(), month: now.getMonth() + 1 };
  return { year: now.getFullYear() };
}

/** Whether the goal's period is the one `now` falls in, on the same local basis a new goal is created on. */
export function goalIsCurrent(goal: GoalPeriod, now: Date): boolean {
  if (goal.periodType !== "year" && goal.periodType !== "month" && goal.periodType !== "week")
    return false;
  const current = currentGoalPeriod(goal.periodType, now);
  return (
    goal.year === current.year &&
    (goal.periodType !== "month" || goal.month === current.month) &&
    (goal.periodType !== "week" || goal.week === current.week)
  );
}

/** The reader's books goal for the year, month or week that `now` is in. */
export const currentGoal = (
  goals: GoalWithProgress[] | undefined,
  period: Goal["periodType"],
  now: Date,
) =>
  goals?.find(
    ({ goal }) => goal.type === "books" && goal.periodType === period && goalIsCurrent(goal, now),
  );

function goalPeriodLabel(goal: {
  periodType: string;
  year: number;
  month: number | null;
  week: number | null;
}): string {
  if (goal.periodType === "month" && goal.month)
    return `${MONTH_NAMES[goal.month - 1]} ${goal.year}`;
  if (goal.periodType === "week" && goal.week) return `week ${goal.week}, ${goal.year}`;
  return `${goal.year}`;
}

type GoalOf = { type: string; target: number } & Parameters<typeof goalPeriodLabel>[0];

/** "12 books in 2026", or how far along: "3 of 12 books in 2026". */
export const goalLine = (goal: GoalOf, progress?: number) =>
  `${progress === undefined ? "" : `${progress} of `}${count(goal.target, goal.type.replace(/s$/, ""))} in ${goalPeriodLabel(goal)}`;

function clamp01(f: number): number {
  if (!Number.isFinite(f)) return 1;
  return Math.min(1, Math.max(0, f));
}

/** Fraction (0..1) of an active goal's period elapsed; weeks start Monday, all in the reader's local time like the period itself. */
export function periodElapsedFraction(periodType: string, now: Date): number {
  const ms = now.getTime();
  const y = now.getFullYear();
  if (periodType === "month") {
    const m = now.getMonth();
    return clamp01(
      (ms - new Date(y, m, 1).getTime()) /
        (new Date(y, m + 1, 1).getTime() - new Date(y, m, 1).getTime()),
    );
  }
  if (periodType === "week") {
    const dow = (now.getDay() + 6) % 7; // Mon=0 .. Sun=6
    const midnight = new Date(y, now.getMonth(), now.getDate()).getTime();
    return clamp01((dow * 86_400_000 + (ms - midnight)) / (7 * 86_400_000));
  }
  return clamp01(
    (ms - new Date(y, 0, 1).getTime()) /
      (new Date(y + 1, 0, 1).getTime() - new Date(y, 0, 1).getTime()),
  );
}

export function goalPacing(
  finished: number,
  target: number,
  fraction: number,
): { onTrack: true } | { onTrack: false; behind: number } {
  const expected = target * fraction;
  if (finished + 1e-9 >= expected) return { onTrack: true };
  return { onTrack: false, behind: Math.max(1, Math.ceil(expected - finished)) };
}
