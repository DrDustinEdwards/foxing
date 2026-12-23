import { plural } from "@drdustinedwards/site-helpers/text";
import { PageShell } from "~/components/page-shell";
import { TopBooks, YearNumbers } from "~/components/reading/recap-parts";
import { Container, EmptyState, PageHeader } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { yearParam } from "~/lib/loader.server";
import { sessionUserFromRequest } from "~/lib/auth.server";
import { createDb, views } from "@foxing/core";
import type { Route } from "./+types/recap";
import { SITE_ORIGIN } from "~/lib/origins";
import { SITE_NAME, buildMeta } from "~/lib/seo";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const year = yearParam(params.year);
  const user = await sessionUserFromRequest(request, env);
  const data =
    year &&
    (await views.recap(createDb(env.DB), { username: params.username }, year, user?.id ?? null));
  if (!data) throw new Response("Not found", { status: 404 });
  return { ...data, year, username: params.username };
}

const yearTitle = (data: { displayName: string; year: number }) =>
  `${data.displayName}'s ${data.year} in reading`;

export function meta({ loaderData: data, params }: Route.MetaArgs) {
  const pathname = `/u/${params.username}/recap/${params.year}`;
  if (!data) return buildMeta({ title: "Year in reading", pathname });
  const title = yearTitle(data);
  const n = data.recap.booksFinished;
  return buildMeta({
    title,
    description: `${data.displayName} finished ${plural(n, "book")} on Foxing in ${data.year}${
      data.recap.topBooks.length ? `, including ${data.recap.topBooks[0].title}` : ""
    }.`,
    pathname,
    image: `${SITE_ORIGIN}/og/recap/${data.username}/${data.year}`,
    imageAlt: `${title} on Foxing`,
    type: "profile",
    noindex: n === 0,
    breadcrumbs: [
      { name: SITE_NAME, path: "/" },
      { name: data.displayName, path: `/u/${data.username}` },
      { name: title, path: pathname },
    ],
  });
}

export default function Recap({ loaderData }: Route.ComponentProps) {
  const { recap, year } = loaderData;
  return (
    <PageShell>
      <Container className="cap-stack" data-gap="8">
        <PageHeader title={yearTitle(loaderData)} />

        {recap.booksFinished === 0 ? (
          <EmptyState title={`No finishes logged in ${year}`} />
        ) : (
          <>
            <YearNumbers recap={recap} />
            <TopBooks books={recap.topBooks} />
          </>
        )}
      </Container>
    </PageShell>
  );
}
