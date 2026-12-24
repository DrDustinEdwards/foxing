import { parsePage } from "capsomer/behavior/pagination";
import { formatCount } from "@drdustinedwards/site-helpers/text";
import { catalogRepo, type Db, views } from "@foxing/core";
import { Discover, type ShortBook } from "~/components/discover";
import { Link } from "capsomer/react/link";
import { Pager } from "~/components/pager";
import { BookCard, BookGrid } from "~/components/book-card";
import { PageShell } from "~/components/page-shell";
import { Container, EmptyState } from "~/components/ui";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { loaderBase } from "~/lib/loader.server";
import { itemList, jsonLd } from "@drdustinedwards/site-helpers/schema";
import { SITE_ORIGIN } from "~/lib/origins";
import { absoluteUrl, buildMeta } from "~/lib/seo";
import "~/styles/books.css";
import type { Route } from "./+types/books";

type Filters = {
  subject?: string;
  era?: string;
  length?: string;
  sort: "title" | "year-desc" | "year-asc";
  page: number;
};

function parseFilters(url: URL): Filters {
  const p = url.searchParams;
  const sort = p.get("sort");
  return {
    subject: catalogRepo.toGenres([p.get("subject") ?? ""])[0],
    era: catalogRepo.resolveEra(p.get("era"))?.slug,
    length: catalogRepo.resolveLength(p.get("length"))?.slug,
    sort: sort === "year-desc" || sort === "year-asc" ? sort : "title",
    page: parsePage(p.get("page")),
  };
}

function query(filters: Filters, override: Partial<Record<string, string | null>>): string {
  const base: Record<string, string | undefined> = {
    subject: filters.subject,
    era: filters.era,
    length: filters.length,
    sort: filters.sort === "title" ? undefined : filters.sort,
    page: filters.page > 1 ? String(filters.page) : undefined,
  };
  for (const [k, v] of Object.entries(override)) base[k] = v ?? undefined;
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(base)) if (v) sp.set(k, v);
  const s = sp.toString();
  return s ? `/books?${s}` : "/books";
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db } = loaderBase(context, request);
  const filters = parseFilters(new URL(request.url));
  const { genres, ...result } = await views.browse(db, filters);
  // Discover's own rows sit above the whole catalog, not above a filtered or later page of it.
  const first = !filters.subject && !filters.era && !filters.length && filters.page === 1;
  return {
    filters,
    result,
    genres,
    discover: first ? await discoverRows(db) : null,
  };
}

async function discoverRows(db: Db) {
  const [reads, writers, short] = await Promise.all([
    views.listedReads(db, { state: "open" }),
    // As a signed-out reader sees it: the page is cached for everyone.
    views.writersIndex(db, null),
    shortBooks(db),
  ]);
  return {
    // Only reads still to start, the soonest first. The day is UTC's, as the start day is stored.
    reads: reads.reads
      .filter((r) => r.opensOn && r.opensOn >= new Date().toISOString().slice(0, 10))
      .sort((a, b) => a.opensOn!.localeCompare(b.opensOn!))
      .slice(0, 2),
    releases: writers.newest.slice(0, 3),
    short,
  };
}

/** Short books (three on a phone, six on a wide screen), a different set each day, with the hours each takes. */
async function shortBooks(db: Db): Promise<ShortBook[]> {
  const list = (page: number) => catalogRepo.listBooks(db, { length: "short", page, pageSize: 6 });
  const { pageCount } = await list(1);
  const day = Math.floor(Date.now() / 86_400_000);
  const { books } = await list((day % Math.max(1, pageCount)) + 1);
  const rows = await Promise.all(books.map((b) => catalogRepo.getBookById(db, b.id, null)));
  return rows.flatMap((b) =>
    // Named one by one: this is public page data, and a book's row holds more than the page shows.
    b?.wordCount
      ? [
          {
            slug: b.slug,
            title: b.title,
            author: b.author,
            coverUrl: b.coverUrl,
            publicationYear: b.publicationYear,
            yearLabel: b.yearLabel,
            hours: Math.max(1, Math.round(b.wordCount / (250 * 60))),
          },
        ]
      : [],
  );
}

export const headers = () => publicPageHeaders({ freshSeconds: 1800, staleSeconds: 86400 });

export function meta({ loaderData: data, location }: Route.MetaArgs) {
  if (!data) return [{ title: "Books | Foxing" }];
  const { filters, result } = data;
  const label = filters.subject
    ? `${catalogRepo.genreLabel(filters.subject)} books`
    : "Browse the library";
  // Only a genre and its pages are indexed; era, length and sort are kept from crawlers in robots.txt (ROBOTS_DISALLOW).
  const canonicalPath = query({ subject: filters.subject, sort: "title", page: filters.page }, {});
  return [
    ...buildMeta({
      title: label,
      page: filters.page,
      description: `Browse ${formatCount(result.total)} readable classics on Foxing. Filter by genre, era, and length.`,
      pathname: location.pathname,
      canonical: absoluteUrl(canonicalPath),
      noindex: filters.page > result.pageCount,
      pageType: "CollectionPage",
    }),
    jsonLd(
      itemList(
        SITE_ORIGIN,
        label,
        data.result.books.map((b) => ({
          name: b.title,
          path: `/books/${b.slug}`,
        })),
      ),
    ),
  ];
}

function FacetLink({
  active,
  to,
  children,
}: {
  active: boolean;
  to: string;
  children: React.ReactNode;
}) {
  return (
    <Link to={to} aria-current={active ? "true" : undefined} className="cap-chip">
      {children}
    </Link>
  );
}

function FacetGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="cap-stack" data-gap="3">
      <p className="group-label">{label}</p>
      <div className="cap-cluster" data-gap="3">
        {children}
      </div>
    </div>
  );
}

export default function Books({ loaderData }: Route.ComponentProps) {
  const { filters, result, genres, discover } = loaderData;
  const anyFilterSet = !!(filters.subject || filters.era || filters.length);
  const activeLabels = [
    filters.subject ? catalogRepo.genreLabel(filters.subject) : null,
    catalogRepo.resolveEra(filters.era)?.label,
    catalogRepo.resolveLength(filters.length)?.label,
  ].filter((l): l is string => !!l);

  return (
    <PageShell>
      <Container>
        <div className="cap-stack" data-gap="8">
          <h1 className="fx-head" data-size="poster">
            Find the next one.
          </h1>
          {discover ? <Discover {...discover} /> : null}

          <section id="books" className="cap-stack" data-gap="5">
            <h2 className="fx-head" data-size="block">
              {formatCount(result.total)} books
            </h2>
            {/* Filters: plain links, no client JS, fully cacheable. A native disclosure, closed on a phone so the
              first books are on screen; from 40rem it is always open and its summary is hidden (styles/books.css). */}
            <details className="fx-books-filters">
              <summary className="fx-summary">
                Filter and sort
                {activeLabels.length ? (
                  <span className="cap-text" data-tone="dim" data-size="small">
                    {activeLabels.join(", ")}
                  </span>
                ) : null}
              </summary>
              <div className="cap-card fx-books-card">
                <FacetGroup label="Genre">
                  {genres.map((g) => (
                    <FacetLink
                      key={g.subject}
                      active={filters.subject === g.subject}
                      to={query(filters, {
                        subject: filters.subject === g.subject ? null : g.subject,
                        page: null,
                      })}
                    >
                      {g.label}
                    </FacetLink>
                  ))}
                </FacetGroup>
                <FacetGroup label="Era">
                  {catalogRepo.ERA_BUCKETS.map((b) => (
                    <FacetLink
                      key={b.slug}
                      active={filters.era === b.slug}
                      to={query(filters, {
                        era: filters.era === b.slug ? null : b.slug,
                        page: null,
                      })}
                    >
                      {b.label}
                    </FacetLink>
                  ))}
                </FacetGroup>
                <FacetGroup label="Length">
                  {catalogRepo.LENGTH_BUCKETS.map((b) => (
                    <FacetLink
                      key={b.slug}
                      active={filters.length === b.slug}
                      to={query(filters, {
                        length: filters.length === b.slug ? null : b.slug,
                        page: null,
                      })}
                    >
                      {b.label}
                    </FacetLink>
                  ))}
                </FacetGroup>
                <div className="fx-ruled fx-books-row">
                  <div className="cap-cluster" data-gap="3">
                    <span className="group-label">Sort</span>
                    {(
                      [
                        ["title", "A to Z"],
                        ["year-desc", "Newest"],
                        ["year-asc", "Oldest"],
                      ] as const
                    ).map(([value, label]) => (
                      <FacetLink
                        key={value}
                        active={filters.sort === value}
                        to={query(filters, {
                          sort: value === "title" ? null : value,
                          page: null,
                        })}
                      >
                        {label}
                      </FacetLink>
                    ))}
                  </div>
                  {anyFilterSet ? (
                    <Link to="/books" className="cap-text link" data-size="small" data-face="ui">
                      Clear filters
                    </Link>
                  ) : null}
                </div>
              </div>
            </details>

            {result.books.length === 0 ? (
              <EmptyState title="No books match those filters" />
            ) : (
              <div className="cap-stack" data-gap="8">
                <BookGrid>
                  {result.books.map((b, i) => (
                    <BookCard key={b.slug} book={b} position={i} />
                  ))}
                </BookGrid>
                <Pager
                  page={result.page}
                  pageCount={result.pageCount}
                  hrefFor={(page) => query(filters, { page: page > 1 ? String(page) : null })}
                />
              </div>
            )}
          </section>
        </div>
      </Container>
    </PageShell>
  );
}
