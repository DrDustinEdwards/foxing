import { catalogRepo } from "@foxing/core";
import { CoverShelf, ShelfNav, shelfBooks } from "~/components/cover-shelf";
import { PageShell } from "~/components/page-shell";
import { Container, PageHeader } from "~/components/ui";
import { loaderBase, staticPageHeaders } from "~/lib/loader.server";
import { itemList, jsonLd } from "@drdustinedwards/site-helpers/schema";
import { plural } from "@drdustinedwards/site-helpers/text";
import { SITE_ORIGIN } from "~/lib/origins";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/picks";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db } = loaderBase(context, request);
  const clubs = await catalogRepo.listExternalClubs(db);
  // Each club shows its newest picks as a row of covers; the club's own page lists them all.
  const lists = await Promise.all(clubs.map((c) => catalogRepo.getClubBySlug(db, c.slug)));
  const shown = new Set<string>();
  const shelves = clubs.map((c, i) => ({
    ...c,
    books: shelfBooks(
      (lists[i]?.picks ?? []).map((p) => ({ ...p.book, year: p.pickYear })),
      shown,
    ),
  }));
  return { clubs: shelves };
}

export const headers = staticPageHeaders;

export function meta({ loaderData: data, location }: Route.MetaArgs) {
  if (!data) return [{ title: "Book club picks | Foxing" }];
  return [
    ...buildMeta({
      title: "Celebrity and retailer book club picks",
      description:
        "Picks from Oprah, Reese, Jenna, Belletrist, and more, gathered in one place on Foxing.",
      pathname: location.pathname,
      pageType: "CollectionPage",
    }),
    jsonLd(
      itemList(
        SITE_ORIGIN,
        "Book club picks",
        data.clubs.map((c) => ({ name: c.name, path: `/picks/${c.slug}` })),
      ),
    ),
  ];
}

export default function Picks({ loaderData }: Route.ComponentProps) {
  const { clubs } = loaderData;
  return (
    <PageShell>
      <Container>
        <PageHeader title="Book club picks" />
        <ShelfNav shelves={clubs.map((c) => ({ slug: c.slug, name: c.shortName ?? c.name }))} />
        <div className="cap-stack" data-gap="8">
          {clubs.map((c, row) => (
            <CoverShelf
              key={c.slug}
              id={c.slug}
              to={`/picks/${c.slug}`}
              name={c.name}
              note={[c.curator, plural(c.pickCount, "pick")].filter(Boolean).join(" · ")}
              count={c.pickCount}
              books={c.books}
              first={row === 0}
            />
          ))}
        </div>
      </Container>
    </PageShell>
  );
}
