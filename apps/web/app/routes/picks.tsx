import { catalogRepo } from "@foxing/core";
import { PageShell } from "~/components/page-shell";
import { CoverShelf, shelfBooks } from "~/components/cover-shelf";
import { Container, PageHeader } from "~/components/ui";
import "~/styles/books.css";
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
  const shelves = await Promise.all(
    clubs.map(async (c) => {
      const picks = (await catalogRepo.getClubBySlug(db, c.slug))?.picks ?? [];
      return { ...c, books: shelfBooks(picks.map((p) => ({ ...p.book, year: p.pickYear }))) };
    }),
  );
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
        <div className="cap-stack" data-gap="8">
          {clubs.map((c, row) => (
            <CoverShelf
              key={c.slug}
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
