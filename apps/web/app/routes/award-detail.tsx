import { Breadcrumb } from "capsomer/react/breadcrumb";
import { routerRenderLink } from "capsomer/react/link";
import { catalogRepo } from "@foxing/core";
import { BookCard, BookGrid } from "~/components/book-card";
import { PageShell } from "~/components/page-shell";
import { Container, PageHeader } from "~/components/ui";
import { loaderBase, staticPageHeaders } from "~/lib/loader.server";
import { itemList, jsonLd } from "@drdustinedwards/site-helpers/schema";
import { SITE_ORIGIN } from "~/lib/origins";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/award-detail";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db } = loaderBase(context, request);
  const award = await catalogRepo.getAwardBySlug(db, params.slug);
  if (!award) throw new Response("Not found", { status: 404 });
  return { award };
}

export const headers = staticPageHeaders;

export function meta({ loaderData: data, location }: Route.MetaArgs) {
  if (!data) return [{ title: "Award not found | Foxing" }];
  const { award } = data;
  return [
    ...buildMeta({
      title: award.name,
      description: `${award.entries.length} ${award.name} winners you can read on Foxing.`,
      pathname: location.pathname,
      pageType: "CollectionPage",
    }),
    jsonLd(
      itemList(
        SITE_ORIGIN,
        award.name,
        award.entries.map((e) => ({ name: e.book.title, path: `/books/${e.book.slug}` })),
      ),
    ),
  ];
}

export default function AwardDetail({ loaderData }: Route.ComponentProps) {
  const { award } = loaderData;
  return (
    <PageShell>
      <Container>
        <Breadcrumb
          className="fx-breadcrumbs"
          renderLink={routerRenderLink}
          items={[
            { label: "Home", href: "/" },
            { label: "Awards", href: "/awards" },
            { label: award.name },
          ]}
        />
        <PageHeader
          title={award.name}
          lede={`${award.scope ? `${award.scope}, ` : ""}${award.entries.length} ${award.entries.length === 1 ? "winner" : "winners"}`}
        />
        <BookGrid>
          {award.entries.map((e) => (
            <div key={`${e.book.slug}-${e.year}`} className="cap-stack" data-gap="3">
              <BookCard book={e.book} headingLevel={2} />
              {e.year ? (
                <p className="fx-award-detail-caps">
                  {e.year} · {e.distinction}
                </p>
              ) : null}
            </div>
          ))}
        </BookGrid>
      </Container>
    </PageShell>
  );
}

export { ErrorBoundary } from "~/components/route-error";
