import { goalIsCurrent } from "@foxing/client";
import { goalsRepo, views } from "@foxing/core";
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
    views.stats(db, user.id),
    goalsRepo.goalsWithProgress(db, user.id, profile.timezone),
  ]);
  const now = new Date();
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
