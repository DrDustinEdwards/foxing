import { formatCount, plural } from "@drdustinedwards/site-helpers/text";
import type { ReadingStats } from "@foxing/types";
import { ChartFrame } from "capsomer/react/chart-frame";
import { Meter } from "capsomer/react/meter";
import "capsomer/meter.css";
import type { ReactNode } from "react";
import { PageShell } from "~/components/page-shell";
import { Container, PageHeader } from "~/components/ui";
import { streakTiles } from "./reading-activity";
import { StatTiles } from "./stat-tiles";
import { genresChart, monthsChart } from "~/lib/reading-charts";
import "~/styles/stats.css";

type StatsData = ReadingStats & {
  goals: Array<{ id: string; target: number; periodType: string; progress: number }>;
};

export function StatsView({ data, notice }: { data: StatsData; notice?: ReactNode }) {
  const { year, finishedThisYear, monthly, genres, streak, goals } = data;

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <PageHeader title="Your stats" />
        {notice}

        <StatTiles
          tiles={[
            ...streakTiles(streak),
            [`finished in ${year}`, formatCount(finishedThisYear)],
            ["pages read", formatCount(streak.totalPagesRead)],
            ["highlights", formatCount(streak.totalHighlights)],
            ["notes", formatCount(streak.totalNotes)],
            ["words looked up", formatCount(streak.totalWordsLookedUp)],
          ]}
        />

        {finishedThisYear > 0 ? (
          <section className="cap-card">
            <ChartFrame draw={monthsChart(monthly, year)} />
          </section>
        ) : null}

        {genres.length > 0 ? (
          <section className="cap-card">
            <ChartFrame draw={genresChart(genres, year)} />
          </section>
        ) : null}

        <section className="cap-stack" data-gap="5">
          <h2 className="cap-title" data-size="3">
            Goals
          </h2>
          {goals.length === 0 ? (
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              No goals set.
            </p>
          ) : (
            <ul className="cap-stack" data-gap="3">
              {goals.map((g) => {
                const of = plural(g.target, "book", undefined, { grouped: true });
                return (
                  <Meter
                    key={g.id}
                    as="li"
                    className="fx-stats-card"
                    label={`${of} this ${g.periodType}`}
                    value={g.progress}
                    max={g.target}
                    display={`${formatCount(g.progress)} / ${formatCount(g.target)}`}
                    valueText={`${formatCount(g.progress)} of ${of} finished this ${g.periodType}`}
                  />
                );
              })}
            </ul>
          )}
        </section>
      </Container>
    </PageShell>
  );
}
