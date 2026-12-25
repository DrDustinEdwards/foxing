import { catalogRepo } from "@foxing/core";
import { BookCard, BookGrid } from "~/components/book-card";
import { PageShell } from "~/components/page-shell";
import { Breadcrumbs, Container, PageHeader } from "~/components/ui";
import { catalogPageHeaders, loaderBase } from "~/lib/loader.server";
import { itemList, jsonLd } from "@drdustinedwards/site-helpers/schema";
import { awardBooks } from "~/lib/award-books";
import { SITE_ORIGIN } from "~/lib/origins";
import { SITE_NAME, buildMeta } from "~/lib/seo";
import type { Route } from "./+types/award-detail";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db } = loaderBase(context, request);
  const award = await catalogRepo.getAwardBySlug(db, params.slug);
  if (!award) throw new Response("Not found", { status: 404 });
  return { award };
}

export const headers = catalogPageHeaders;

export function meta({ loaderData: data, location }: Route.MetaArgs) {
  if (!data) return [{ title: "Award not found | Foxing" }];
  const { award } = data;
  return [
    ...buildMeta({
      title: award.name,
      description: `${award.name}: ${awardBooks(award.entries.length, award.scope)}, on Foxing.`,
      pathname: location.pathname,
      pageType: "CollectionPage",
      breadcrumbs: [
        { name: SITE_NAME, path: "/" },
        { name: "Awards", path: "/awards" },
        { name: award.name, path: location.pathname },
      ],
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
        <Breadcrumbs
          trail={[
            { label: "Home", to: "/" },
            { label: "Awards", to: "/awards" },
            { label: award.name },
          ]}
        />
        <PageHeader title={award.name} lede={awardBooks(award.entries.length, award.scope)} />
        <BookGrid>
          {award.entries.map((e) => (
            <div key={`${e.book.slug}-${e.year}`} className="cap-stack" data-gap="3">
              <BookCard book={e.book} headingLevel={2} />
              {e.year ? (
                <p className="group-label">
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
