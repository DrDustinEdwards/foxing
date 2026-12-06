import { describe, expect, it } from "vitest";
import {
  currentGoalPeriod,
  goalIsCurrent,
  isoWeek,
  periodElapsedFraction,
} from "../../client/src/goals";
import { periodRange } from "../src/repositories/goals";

// Local dates, like the forms: new Date(y, m, d) is the reader's own day.
describe("isoWeek", () => {
  it("puts the last days of December in week 1 of the next year", () => {
    expect(isoWeek(new Date(2029, 11, 31))).toEqual({ year: 2030, week: 1 });
  });
  it("puts the first days of January in the last week of the previous year", () => {
    expect(isoWeek(new Date(2027, 0, 1))).toEqual({ year: 2026, week: 53 });
    expect(isoWeek(new Date(2026, 0, 1))).toEqual({ year: 2026, week: 1 });
  });
  it("is the same week the server reads back for that goal", () => {
    const now = new Date(2029, 11, 31, 12);
    const { year, week } = currentGoalPeriod("week", now);
    const { start, end } = periodRange("week", year, null, week, null);
    expect(start.getTime()).toBeLessThanOrEqual(Date.UTC(2029, 11, 31, 12));
    expect(end.getTime()).toBeGreaterThan(Date.UTC(2029, 11, 31, 12));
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

describe("periodElapsedFraction", () => {
  it("is 0 at the start of the week and about half at midweek", () => {
    expect(periodElapsedFraction("week", new Date(2026, 5, 15))).toBe(0); // a Monday
    expect(periodElapsedFraction("week", new Date(2026, 5, 18, 12))).toBeCloseTo(0.5, 5);
  });
});
