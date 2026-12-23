import { goalsRepo, views } from "@foxing/core";
import { StatsView } from "~/components/reading/stats-view";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/stats";
import { noindexPageMeta } from "~/lib/seo";

export function meta() {
  return noindexPageMeta("Reading stats | Foxing");
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, user } = await requireProfile(context, request);
  const [stats, goals] = await Promise.all([
    views.stats(db, user.id),
    goalsRepo.listGoals(db, user.id),
  ]);
  return {
    ...stats,
    goals: goals.map((g) => ({
      id: g.id,
      type: g.type,
      target: g.target,
      periodType: g.periodType,
    })),
  };
}

export default function Stats({ loaderData }: Route.ComponentProps) {
  return <StatsView data={loaderData} />;
}

export const handle = { hydrate: true };
