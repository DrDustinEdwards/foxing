import { count } from "@foxing/client/read-words";
import type * as W from "@foxing/types";

/** Today's one line on the reader's own record: the streak and this year's goal, or the way to set a goal. Null until both have loaded. */
export function recordLine(
  streak: W.Streak | undefined,
  goals: W.GoalWithProgress[] | undefined,
  year: number,
): string | null {
  if (!streak || !goals) return null;
  const goal = goals.find(
    (g) => g.goal.type === "books" && g.goal.periodType === "year" && g.goal.year === year,
  );
  const parts = [
    streak.currentStreak > 0 ? `${count(streak.currentStreak, "day")} in a row` : null,
    goal
      ? `${goal.progress.toLocaleString()} of ${count(goal.goal.target, "book")} this year`
      : null,
  ].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(" · ") : "Set a reading goal";
}
