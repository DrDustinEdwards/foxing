import type { ReadingStats } from "@foxing/types";
import { expect, test } from "vitest";
import { genresWords, goalWords, monthsWords, statsTiles } from "../src/stats-words";

test("counts one day, one book, and thousands as they are written", () => {
  const streak = {
    currentStreak: 1,
    longestStreak: 1204,
    totalBooksFinished: 3,
    totalHighlights: 0,
    totalNotes: 4,
    totalPagesRead: 0,
    totalWordsLookedUp: 0,
    lastReadDate: null,
  };
  expect(
    statsTiles({ streak, year: 2026, finishedThisYear: 2 } as ReadingStats).map(([, v]) => v),
  ).toEqual(["1 day", "1,204 days", "3", "2", "0", "0", "4", "0"]);
  expect(goalWords({ target: 1, periodType: "week" }, 0).spoken).toBe(
    "0 of 1 book finished this week",
  );
});

test("a chart's words name the top month and the top genre", () => {
  expect(monthsWords([0, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0], 2026).alt).toBe(
    "3 books finished in 2026, the most in February (2).",
  );
  const genres = [
    { name: "Gothic", value: 2 },
    { name: "Satire", value: 1 },
  ];
  expect(genresWords(genres, 2026).alt).toBe(
    "Gothic led 2026 with 2 books, of the 2 most-read genres.",
  );
});
