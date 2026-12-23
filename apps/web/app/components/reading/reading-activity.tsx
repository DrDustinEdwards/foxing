import { formatCount, plural } from "@drdustinedwards/site-helpers/text";
import type { Streak } from "@foxing/types";
import { ChartFrame } from "capsomer/react/chart-frame";
import { WEEKS_TITLE, weeksChart } from "~/lib/reading-charts";
import "~/styles/stats.css";

type Tile = [label: string, value: string];

export const streakTiles = (streak: Streak): Tile[] => [
  ["current streak", plural(streak.currentStreak, "day", undefined, { grouped: true })],
  ["longest streak", plural(streak.longestStreak, "day", undefined, { grouped: true })],
  ["books finished, all time", formatCount(streak.totalBooksFinished)],
];

export function StatTiles({ tiles }: { tiles: Tile[] }) {
  return (
    <dl className="fx-stats-grid">
      {tiles.map(([label, value]) => (
        <div key={label} className="cap-card fx-flip">
          <dt className="fx-caps fx-stats-caps">{label}</dt>
          <dd className="cap-title" data-size="2">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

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
