import { formatCount, plural } from "@drdustinedwards/site-helpers/text";
import type { Streak } from "@foxing/types";
import { ChartFrame } from "capsomer/react/chart-frame";
import { WEEKS_TITLE, weeksChart } from "~/lib/reading-charts";
import { StatTiles, type Tile } from "./stat-tiles";
import "~/styles/stats.css";

export const streakTiles = (streak: Streak): Tile[] => [
  ["current streak", plural(streak.currentStreak, "day", undefined, { grouped: true })],
  ["longest streak", plural(streak.longestStreak, "day", undefined, { grouped: true })],
  ["books finished, all time", formatCount(streak.totalBooksFinished)],
];

export function ReadingActivity({
  weeks,
  streak,
}: {
  weeks: Array<{ start: number; books: number }>;
  streak: Streak;
}) {
  return (
    <section className="cap-stack">
      <h2 className="cap-title" data-size="3">
        Reading activity
      </h2>
      <div className="cap-card">
        {weeks.some((w) => w.books > 0) ? (
          <ChartFrame draw={weeksChart(weeks)} />
        ) : (
          <ChartFrame
            noData={{
              title: WEEKS_TITLE,
              reason: "No books finished in the last year.",
            }}
          />
        )}
      </div>
      <StatTiles
        tiles={[...streakTiles(streak), ["highlights", formatCount(streak.totalHighlights)]]}
      />
    </section>
  );
}
