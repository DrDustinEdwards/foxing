import type * as W from "@foxing/types";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Today's one line on the reader's own record: the streak and this year's goal, or the way to set a goal. */
export function recordLine(
  streak: W.Streak | undefined,
  goals: W.GoalWithProgress[] | undefined,
  year: number,
): string {
  const goal = goals?.find(
    (g) => g.goal.type === "books" && g.goal.periodType === "year" && g.goal.year === year,
  );
  const parts = [
    streak && streak.currentStreak > 0
      ? `${count(streak.currentStreak, "day", "days")} in a row`
      : null,
    goal ? `${goal.progress} of ${count(goal.goal.target, "book", "books")} this year` : null,
  ].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(" · ") : "Set a reading goal";
}
