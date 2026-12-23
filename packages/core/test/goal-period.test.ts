import { describe, expect, it } from "vitest";
import { currentGoalPeriod } from "../../client/src/goals";
import { periodRange } from "../src/repositories/goals";

// periodRange is the pure date math behind books-goal progress. The D1-backed count and the event are covered by the API
// integration tests in apps/web.
describe("periodRange", () => {
  it("month: December rolls the end into the next year", () => {
    const { start, end } = periodRange("month", 2026, 12);
    expect(start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(end.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("week: ISO week 1 of 2026 starts Monday 2025-12-29", () => {
    // 2026-01-01 is a Thursday, so ISO week 1 (contains the first Thursday)
    // starts on Monday 2025-12-29.
    const { start, end } = periodRange("week", 2026, undefined, 1);
    expect(start.toISOString()).toBe("2025-12-29T00:00:00.000Z");
    expect(end.toISOString()).toBe("2026-01-05T00:00:00.000Z");
  });

  it("falls back to the full year when month/week is missing", () => {
    const { start, end } = periodRange("month", 2026);
    expect(start.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(end.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("runs from midnight to midnight where the reader is, across a clock change", () => {
    const { start, end } = periodRange("month", 2026, 3, null, "America/New_York");
    expect(start.toISOString()).toBe("2026-03-01T05:00:00.000Z");
    expect(end.toISOString()).toBe("2026-04-01T04:00:00.000Z");
  });

  it("reads back the week the apps save a goal under", () => {
    const now = new Date(2029, 11, 31, 12);
    const { year, week } = currentGoalPeriod("week", now);
    const { start, end } = periodRange("week", year, null, week, null);
    expect(start.getTime()).toBeLessThanOrEqual(Date.UTC(2029, 11, 31, 12));
    expect(end.getTime()).toBeGreaterThan(Date.UTC(2029, 11, 31, 12));
  });
});
