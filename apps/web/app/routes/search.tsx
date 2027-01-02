import { catalogRepo, views } from "@foxing/core";
import { pageHref, parsePage } from "capsomer/behavior/pagination";
import { Link } from "capsomer/react/link";
import { CoverShelf, shelfBooks } from "~/components/cover-shelf";
import { PageShell } from "~/components/page-shell";
import { SearchBox } from "~/components/search-box";
import { FilterBar } from "~/components/search/filter-bar";
import { GroupedResults } from "~/components/search/grouped-results";
import { Pager } from "~/components/pager";
import { Container, PageHeader } from "~/components/ui";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { loaderBase } from "~/lib/loader.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/search";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db } = loaderBase(context, request);
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const page = parsePage(url.searchParams.get("page"));
  const filters = {
    genre: catalogRepo.toGenres([url.searchParams.get("genre") ?? ""])[0],
    era: catalogRepo.resolveEra(url.searchParams.get("era"))?.slug,
    length: catalogRepo.resolveLength(url.searchParams.get("length"))?.slug,
  };

  if (!q) {
    // Nothing asked yet: a row of the library to look at, a different one each day.
    const day = await catalogRepo.listDayBooks(db, Math.floor(Date.now() / 86_400_000), 18);
    return { q, filters, result: null, shelf: shelfBooks(day) };
  }
  const result = await views.search(db, q, {
    page,
    subject: filters.genre,
    era: filters.era,
    length: filters.length,
  });
  return { q, filters, result, shelf: [] };
}

export function headers(): HeadersInit {
  return publicPageHeaders({ freshSeconds: 120, staleSeconds: 600 });
}

export function meta({ loaderData: data, location }: Route.MetaArgs) {
  const q = data?.q;
  return buildMeta({
    title: q ? `Search: ${q}` : "Search",
    description: "Search the Foxing catalog by title or author.",
    pathname: location.pathname,
    noindex: true,
  });
}

/** Searches that show what the box finds: an author, a character, a title. */
const TRY = ["Jane Austen", "Heathcliff", "Captain Ahab", "Dostoevsky", "Frankenstein"];

const WAYS = [
  ["/books", "Every book"],
  ["/awards", "Award winners"],
  ["/picks", "Book club picks"],
] as const;

export default function Search({ loaderData }: Route.ComponentProps) {
  const { q, filters, result, shelf } = loaderData;

  function hrefFor(page: number) {
    return pageHref(
      "/search",
      { q, genre: filters.genre, era: filters.era, length: filters.length },
      page,
    );
  }

  return (
    <PageShell>
      <Container>
        <PageHeader title="Search" />
        <div className="cap-stack" data-gap="7">
          <div className="cap-stack" data-gap="6">
            <SearchBox initialQuery={q} />
            {result ? <FilterBar q={q} genres={result.genres} active={filters} /> : null}
          </div>
          {result ? (
            <div className="cap-stack" data-gap="8">
              <GroupedResults
                q={q}
                books={result.books}
                bookTotal={result.total}
                fuzzy={result.fuzzy}
                authors={result.authors}
              />
              <Pager
                page={result.page}
                pageCount={result.pageCount}
                hrefFor={hrefFor}
                label="Result pages"
              />
            </div>
          ) : (
            <div className="cap-stack" data-gap="9">
              <section className="cap-stack" data-gap="4">
                <h2 className="fx-head" data-size="block">
                  Search a title, an author, or a character
                </h2>
                <nav aria-label="Searches to try" className="cap-cluster" data-gap="3">
                  {TRY.map((t) => (
                    <Link key={t} to={`/search?q=${encodeURIComponent(t)}`} className="cap-chip">
                      {t}
                    </Link>
                  ))}
                </nav>
              </section>
              {shelf.length > 0 ? (
                <CoverShelf
                  id="library"
                  to="/books"
                  name="From the library"
                  note="A different row each day."
                  count={shelf.length}
                  books={shelf}
                  first
                />
              ) : null}
              <nav aria-label="Other ways to find a book" className="cap-cluster" data-gap="3">
                {WAYS.map(([href, label]) => (
                  <Link key={href} to={href} className="cap-chip">
                    {label}
                  </Link>
                ))}
              </nav>
            </div>
          )}
        </div>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
