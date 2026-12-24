import { describe, expect, it } from "vitest";
import type { GoalWithProgress } from "@foxing/types";
import { currentGoal, goalIsCurrent, isoWeek, periodElapsedFraction } from "../src/goals";

// Local dates, like the forms: new Date(y, m, d) is the reader's own day.
describe("isoWeek", () => {
  it("puts the last days of December in week 1 of the next year", () => {
    expect(isoWeek(new Date(2029, 11, 31))).toEqual({ year: 2030, week: 1 });
  });
  it("puts the first days of January in the last week of the previous year", () => {
    expect(isoWeek(new Date(2027, 0, 1))).toEqual({ year: 2026, week: 53 });
    expect(isoWeek(new Date(2026, 0, 1))).toEqual({ year: 2026, week: 1 });
  });
});

describe("goalIsCurrent", () => {
  it("matches a week goal saved under the ISO week-year", () => {
    const now = new Date(2029, 11, 31);
    expect(goalIsCurrent({ periodType: "week", year: 2030, week: 1 }, now)).toBe(true);
    expect(goalIsCurrent({ periodType: "week", year: 2029, week: 1 }, now)).toBe(false);
  });
  it("matches month and year goals on the calendar", () => {
    const now = new Date(2026, 5, 15);
    expect(goalIsCurrent({ periodType: "month", year: 2026, month: 6 }, now)).toBe(true);
    expect(goalIsCurrent({ periodType: "month", year: 2026, month: 7 }, now)).toBe(false);
    expect(goalIsCurrent({ periodType: "year", year: 2026 }, now)).toBe(true);
  });
});

describe("currentGoal", () => {
  it("is the books goal of the period now is in, not an old one or one of another kind", () => {
    const goal = (id: string, type: string, periodType: string, year: number) =>
      ({ goal: { id, type, periodType, year, month: 6 } }) as GoalWithProgress;
    const goals = [
      goal("old", "books", "year", 2025),
      goal("pages", "pages", "year", 2026),
      goal("month", "books", "month", 2026),
      goal("year", "books", "year", 2026),
    ];
    const now = new Date(2026, 5, 15);
    expect(currentGoal(goals, "year", now)?.goal.id).toBe("year");
    expect(currentGoal(goals, "month", now)?.goal.id).toBe("month");
    expect(currentGoal(goals, "week", now)).toBeUndefined();
    expect(currentGoal(undefined, "year", now)).toBeUndefined();
  });
});

describe("periodElapsedFraction", () => {
  it("is 0 at the start of the week and about half at midweek", () => {
    expect(periodElapsedFraction("week", new Date(2026, 5, 15))).toBe(0); // a Monday
    expect(periodElapsedFraction("week", new Date(2026, 5, 18, 12))).toBeCloseTo(0.5, 5);
  });
});
