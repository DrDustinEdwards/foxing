import { localYear, views } from "@foxing/core";
import { YearView } from "~/components/reading/year-view";
import { yearParam } from "~/lib/loader.server";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/year";
import { noindexPageMeta } from "~/lib/seo";

export function meta() {
  return noindexPageMeta("Your year in reading | Foxing");
}

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, user, profile } = await requireProfile(context, request);
  const thisYear = localYear(Date.now(), profile.timezone);
  const year = yearParam(params.year) ?? thisYear;
  const data = await views.recap(db, { userId: user.id }, year, user.id);
  if (!data) throw new Response("Not found", { status: 404 });

  const years = new Set<number>([year]);
  for (let y = thisYear; y >= thisYear - 6; y--) years.add(y);
  return {
    ...data,
    share: views.myProfile(profile, null).visibility.profile === "public",
    year,
    thisYear,
    years: [...years].sort((a, b) => b - a),
  };
}

export default function Year({ loaderData }: Route.ComponentProps) {
  return (
    <YearView
      data={loaderData}
      share={loaderData.share}
      yearHref={(y) => (y === loaderData.thisYear ? "/year" : `/year/${y}`)}
    />
  );
}

export const handle = { hydrate: true };
