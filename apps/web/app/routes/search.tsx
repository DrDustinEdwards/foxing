import { catalogRepo, views } from "@foxing/core";
import { pageHref, parsePage } from "capsomer/behavior/pagination";
import { Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { SearchBox } from "~/components/search-box";
import { Classics } from "~/components/search/classics";
import { OwnCopy } from "~/components/search/own-copy";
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

  if (!q) return { q, filters, result: null };
  const result = await views.search(db, q, {
    page,
    subject: filters.genre,
    era: filters.era,
    length: filters.length,
  });
  return { q, filters, result };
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

export default function Search({ loaderData }: Route.ComponentProps) {
  const { q, filters, result } = loaderData;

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
              <Classics classics={result.classics} />
              <OwnCopy key={q} title={result.books.length || result.authors.length ? "" : q} />
              <Pager
                page={result.page}
                pageCount={result.pageCount}
                hrefFor={hrefFor}
                label="Result pages"
              />
            </div>
          ) : (
            <p className="cap-text" data-tone="muted" data-face="ui">
              Start typing to search, or{" "}
              <Link to="/books" className="link">
                browse the whole library
              </Link>
              .
            </p>
          )}
        </div>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
