import type * as W from "@foxing/types";
import { expect, test } from "vitest";
import { recordLine } from "../lib/record-line";

const now = new Date(2026, 5, 15);
const streak = (currentStreak: number) => ({ currentStreak }) as W.Streak;
const goal = (year: number, progress: number, target: number, periodType = "year") =>
  ({ goal: { type: "books", periodType, year, month: 6, target }, progress }) as W.GoalWithProgress;

test("shows the streak and this year's goal together", () => {
  expect(recordLine(streak(4), [goal(2026, 3, 12)], now)).toBe(
    "4 days in a row. 3 of 12 books this year",
  );
  expect(recordLine(streak(1), [goal(2026, 0, 1)], now)).toBe(
    "1 day in a row. 0 of 1 book this year",
  );
});

test("leaves out a streak of none, and a goal for another year or a shorter period", () => {
  expect(recordLine(streak(0), [goal(2025, 9, 10), goal(2026, 1, 2, "month")], now)).toBe(
    "Set a reading goal",
  );
  expect(recordLine(streak(0), [], now)).toBe("Set a reading goal");
});

test("says nothing until the streak and the goals have both loaded", () => {
  expect(recordLine(undefined, [], now)).toBeNull();
  expect(recordLine(streak(3), undefined, now)).toBeNull();
});
