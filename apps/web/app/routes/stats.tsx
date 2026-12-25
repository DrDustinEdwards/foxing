import { goalIsCurrent } from "@foxing/client";
import { goalsRepo, localDate, views } from "@foxing/core";
import { StatsView } from "~/components/reading/stats-view";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/stats";
import { noindexPageMeta } from "~/lib/seo";

export function meta() {
  return noindexPageMeta("Reading stats | Foxing");
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, user, profile } = await requireProfile(context, request);
  const [stats, goals] = await Promise.all([
    views.stats(db, user.id, Date.now(), profile),
    goalsRepo.goalsWithProgress(db, user.id, profile.timezone),
  ]);
  // The period is the one on the reader's own calendar, as their goals and /today count it, not the server's UTC one.
  const now = localDate(Date.now(), profile.timezone);
  return {
    ...stats,
    goals: goals
      .filter(({ goal }) => goalIsCurrent(goal, now))
      .map(({ goal, progress }) => ({
        id: goal.id,
        target: goal.target,
        periodType: goal.periodType,
        progress,
      })),
  };
}

export default function Stats({ loaderData }: Route.ComponentProps) {
  return <StatsView data={loaderData} />;
}

export const handle = { hydrate: true };
