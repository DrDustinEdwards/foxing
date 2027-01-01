import { catalogRepo } from "@foxing/core";
import { PageShell } from "~/components/page-shell";
import { CoverShelf, shelfBooks } from "~/components/cover-shelf";
import { Container, PageHeader } from "~/components/ui";
import "~/styles/books.css";
import { loaderBase, staticPageHeaders } from "~/lib/loader.server";
import { itemList, jsonLd } from "@drdustinedwards/site-helpers/schema";
import { awardBooks } from "~/lib/award-books";
import { SITE_ORIGIN } from "~/lib/origins";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/awards";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db } = loaderBase(context, request);
  const awards = await catalogRepo.listAwards(db);
  // Each prize shows its newest winners as a row of covers; the prize's own page lists them all.
  const shelves = await Promise.all(
    awards.map(async (a) => {
      const entries = (await catalogRepo.getAwardBySlug(db, a.slug))?.entries ?? [];
      return { ...a, books: shelfBooks(entries.map((e) => ({ ...e.book, year: e.year }))) };
    }),
  );
  return { awards: shelves };
}

export const headers = staticPageHeaders;

export function meta({ loaderData: data, location }: Route.MetaArgs) {
  if (!data) return [{ title: "Awards | Foxing" }];
  return [
    ...buildMeta({
      title: "Award winners",
      description:
        "Nobel, Pulitzer, Newbery, and more. Browse award-winning classics you can read on Foxing.",
      pathname: location.pathname,
      pageType: "CollectionPage",
    }),
    jsonLd(
      itemList(
        SITE_ORIGIN,
        "Award winners",
        data.awards.map((a) => ({ name: a.name, path: `/awards/${a.slug}` })),
      ),
    ),
  ];
}

export default function Awards({ loaderData }: Route.ComponentProps) {
  const { awards } = loaderData;
  return (
    <PageShell>
      <Container>
        <PageHeader title="Award winners" />
        <div className="cap-stack" data-gap="8">
          {awards.map((a, row) => (
            <CoverShelf
              key={a.slug}
              to={`/awards/${a.slug}`}
              name={a.name}
              note={awardBooks(a.count, a.scope)}
              count={a.count}
              books={a.books}
              first={row === 0}
            />
          ))}
        </div>
      </Container>
    </PageShell>
  );
}
