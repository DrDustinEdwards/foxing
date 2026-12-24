import { NO_GOALS, goalWords, statsTiles } from "@foxing/client/stats-words";
import type { ReadingStats } from "@foxing/types";
import { ChartFrame } from "capsomer/react/chart-frame";
import { Meter } from "capsomer/react/meter";
import "capsomer/meter.css";
import type { ReactNode } from "react";
import { PageShell } from "~/components/page-shell";
import { Container, PageHeader } from "~/components/ui";
import { StatTiles } from "./reading-activity";
import { genresChart, monthsChart } from "~/lib/reading-charts";
import "~/styles/stats.css";

type StatsData = ReadingStats & {
  goals: Array<{ id: string; target: number; periodType: string; progress: number }>;
};

export function StatsView({ data, notice }: { data: StatsData; notice?: ReactNode }) {
  const { year, finishedThisYear, monthly, genres, goals } = data;

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <PageHeader title="Your stats" />
        {notice}

        <StatTiles tiles={statsTiles(data)} />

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
              {NO_GOALS}
            </p>
          ) : (
            <ul className="cap-stack" data-gap="3">
              {goals.map((g) => {
                const words = goalWords(g, g.progress);
                return (
                  <Meter
                    key={g.id}
                    as="li"
                    className="py-3 fx-stats-card"
                    label={words.label}
                    value={g.progress}
                    max={g.target}
                    display={words.display}
                    valueText={words.spoken}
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
