import { goalIsCurrent, useGoals, useStreak } from "@foxing/client";
import { createDb, libraryRepo, localDay, views } from "@foxing/core";
import { useState } from "react";
import { CreateGoal, GoalItem } from "~/components/goal-form";
import { ReadingActivity } from "~/components/reading/reading-activity";
import { PageShell } from "~/components/page-shell";
import { Container, EmptyState, PageHeader } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/goals";
import { noindexPageMeta } from "~/lib/seo";

export function meta() {
  return noindexPageMeta("Reading goals | Foxing");
}

const DAY_MS = 86_400_000;
const WEEKS = 53;

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user, profile } = await requireProfile(env, request);

  // Finish dates are the only real per-day reading signal in D1 (reading_sessions are unpopulated on web).
  const db = createDb(env.DB);
  // Weeks are Sunday to Saturday on the reader's own calendar, counted in whole days since 1970-01-01, a Thursday.
  const day = (at: number) => localDay(at, profile.timezone);
  const today = day(Date.now());
  const firstSunday = today - ((today + 4) % 7) - (WEEKS - 1) * 7;
  const [goals, streak, finished] = await Promise.all([
    views.goals(db, user.id),
    views.streak(db, user.id),
    libraryRepo.listFinishedInRangeForStats(
      db,
      user.id,
      user.id,
      (firstSunday - 1) * DAY_MS,
      Date.now() + DAY_MS,
    ),
  ]);

  const weeks = Array.from({ length: WEEKS }, (_, w) => ({
    start: (firstSunday + w * 7) * DAY_MS,
    books: 0,
  }));
  for (const b of finished) {
    const w = b.finishedAt ? Math.floor((day(b.finishedAt.getTime()) - firstSunday) / 7) : -1;
    if (weeks[w]) weeks[w].books += 1;
  }

  return { goals, weeks, streak };
}

export default function Goals({ loaderData }: Route.ComponentProps) {
  const { weeks } = loaderData;
  const goals = useGoals(loaderData.goals).data;
  const streak = useStreak(loaderData.streak).data;
  const [now] = useState(() => new Date());
  const active = goals.filter((g) => goalIsCurrent(g.goal, now));
  const past = goals.filter((g) => !goalIsCurrent(g.goal, now));

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <PageHeader title="Reading goals" />

        <CreateGoal />

        <section className="cap-stack">
          <h2 className="cap-title" data-size="3">
            Active
          </h2>
          {active.length === 0 ? (
            <EmptyState title="No active goals." />
          ) : (
            <ul className="cap-stack" data-gap="4">
              {active.map((g) => (
                <GoalItem key={g.goal.id} row={g} active now={now} />
              ))}
            </ul>
          )}
        </section>

        {past.length > 0 ? (
          <section className="cap-stack">
            <h2 className="cap-title" data-size="3">
              Past
            </h2>
            <ul className="cap-stack" data-gap="4">
              {past.map((g) => (
                <GoalItem key={g.goal.id} row={g} active={false} now={now} />
              ))}
            </ul>
          </section>
        ) : null}

        <ReadingActivity weeks={weeks} streak={streak} />
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
