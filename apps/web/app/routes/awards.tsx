import { catalogRepo } from "@foxing/core";
import { PageShell } from "~/components/page-shell";
import { Button, Container, PageHeader } from "~/components/ui";
import { CoverImage } from "~/components/cover-image";
import { Link } from "capsomer/react/link";
import { bookHref } from "~/lib/book-href";
import "~/styles/books.css";
import { loaderBase, staticPageHeaders } from "~/lib/loader.server";
import { itemList, jsonLd } from "@drdustinedwards/site-helpers/schema";
import { awardBooks } from "~/lib/award-books";
import { SITE_ORIGIN } from "~/lib/origins";
import { buildMeta } from "~/lib/seo";
import type { CSSProperties } from "react";
import type { Route } from "./+types/awards";

/** The covers a prize shows on this page: one row on a wide screen. */
const SHELF = 6;

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db } = loaderBase(context, request);
  const awards = await catalogRepo.listAwards(db);
  // Each prize shows its newest winners as a row of covers; the prize's own page lists them all.
  const shelves = await Promise.all(
    awards.map(async (a) => {
      const entries = (await catalogRepo.getAwardBySlug(db, a.slug))?.entries ?? [];
      const seen = new Map(entries.map((e) => [e.book.slug, e.book]));
      return {
        ...a,
        // Named one by one: this is public page data, and a book's card holds more than the row shows.
        books: [...seen.values()].slice(0, SHELF).map((b) => ({
          slug: b.slug,
          title: b.title,
          author: b.author,
          coverUrl: b.coverUrl,
        })),
      };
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
            <section key={a.slug} className="cap-stack" data-gap="4">
              <div className="cap-spread fx-shelf-head" data-align="end">
                <div>
                  <h2 className="fx-head" data-size="block">
                    <Link to={`/awards/${a.slug}`}>{a.name}</Link>
                  </h2>
                  <p className="fx-small-dim">{awardBooks(a.count, a.scope)}</p>
                </div>
                {a.count > a.books.length ? (
                  <Button to={`/awards/${a.slug}`} variant="secondary">
                    See all {a.count}
                  </Button>
                ) : null}
              </div>
              <ul
                className="fx-discover-short"
                // A prize with few books here still fills its row: its covers widen, and three or fewer become boxes.
                data-boxes={a.books.length <= 3 || undefined}
                style={
                  a.books.length < SHELF
                    ? ({ "--fx-shelf": a.books.length } as CSSProperties)
                    : undefined
                }
              >
                {a.books.map((b, i) => (
                  <li key={b.slug}>
                    <Link to={bookHref(b.slug)} className="cap-stack" data-gap="2">
                      <CoverImage
                        src={b.coverUrl}
                        priority={row === 0 && i === 0}
                        eager={row === 0}
                        alt=""
                        fallbackLabel={b.title}
                        sizes="(min-width: 64rem) 220px, 150px"
                      />
                      <strong>{b.title}</strong>
                      <span className="fx-small-dim">{b.author}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </Container>
    </PageShell>
  );
}
