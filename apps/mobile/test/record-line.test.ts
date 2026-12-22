import type * as W from "@foxing/types";
import { expect, test } from "vitest";
import { recordLine } from "../lib/record-line";

const streak = (currentStreak: number) => ({ currentStreak }) as W.Streak;
const goal = (year: number, progress: number, target: number, periodType = "year") =>
  ({ goal: { type: "books", periodType, year, target }, progress }) as W.GoalWithProgress;

test("shows the streak and this year's goal together", () => {
  expect(recordLine(streak(4), [goal(2026, 3, 12)], 2026)).toBe(
    "4 days in a row · 3 of 12 books this year",
  );
  expect(recordLine(streak(1), [goal(2026, 0, 1)], 2026)).toBe(
    "1 day in a row · 0 of 1 book this year",
  );
});

test("leaves out a streak of none, and a goal for another year or a shorter period", () => {
  expect(recordLine(streak(0), [goal(2025, 9, 10), goal(2026, 1, 2, "month")], 2026)).toBe(
    "Set a reading goal",
  );
  expect(recordLine(streak(0), [], 2026)).toBe("Set a reading goal");
});

test("says nothing until the streak and the goals have both loaded", () => {
  expect(recordLine(undefined, [], 2026)).toBeNull();
  expect(recordLine(streak(3), undefined, 2026)).toBeNull();
});
