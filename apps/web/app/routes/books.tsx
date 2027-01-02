import { WRITERS_OPEN } from "@foxing/client/not-open";
import { parsePage } from "capsomer/behavior/pagination";
import { count, WORDS_PER_MINUTE } from "@foxing/client/read-words";
import { catalogRepo, type Db, listChapters, toBookChapter, views } from "@foxing/core";
import { minutesFrom } from "~/lib/tonight";
import { Discover, type ShortBook } from "~/components/discover";
import { Link } from "capsomer/react/link";
import { Pager } from "~/components/pager";
import { BookCard, BookGrid } from "~/components/book-card";
import { PageShell } from "~/components/page-shell";
import { Container, EmptyState, Filters, PageHeader } from "~/components/ui";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { loaderBase } from "~/lib/loader.server";
import { itemList, jsonLd } from "@drdustinedwards/site-helpers/schema";
import { SITE_ORIGIN } from "~/lib/origins";
import { absoluteUrl, buildMeta } from "~/lib/seo";
import "~/styles/books.css";
import type { Route } from "./+types/books";

type BookFilters = {
  subject?: string;
  era?: string;
  length?: string;
  sort: "awards" | "title" | "year-desc" | "year-asc";
  page: number;
};

function parseFilters(url: URL): BookFilters {
  const p = url.searchParams;
  const sort = p.get("sort");
  return {
    subject: catalogRepo.toGenres([p.get("subject") ?? ""])[0],
    era: catalogRepo.resolveEra(p.get("era"))?.slug,
    length: catalogRepo.resolveLength(p.get("length"))?.slug,
    sort: sort === "title" || sort === "year-desc" || sort === "year-asc" ? sort : "awards",
    page: parsePage(p.get("page")),
  };
}

function query(filters: BookFilters, override: Partial<Record<string, string | null>>): string {
  const base: Record<string, string | undefined> = {
    subject: filters.subject,
    era: filters.era,
    length: filters.length,
    sort: filters.sort === "awards" ? undefined : filters.sort,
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
  const [reads, releases, short] = await Promise.all([
    views.startingReads(db, 2),
    // As a signed-out reader sees it: the page is cached for everyone.
    WRITERS_OPEN ? views.writersIndex(db, null).then((w) => w.newest.slice(0, 3)) : [],
    shortBooks(db),
  ]);
  return { reads, releases, short };
}

/** Short books (three on a phone, six on a wide screen), a different set each day, with the time each takes. */
async function shortBooks(db: Db): Promise<ShortBook[]> {
  const rows = await catalogRepo.listDayBooks(db, Math.floor(Date.now() / 86_400_000), 6, "short");
  // Named one by one: this is public page data, and a book's row holds more than the page shows.
  return Promise.all(
    rows.map(async (b) => {
      // The time the book's own page gives: its body chapters' minutes, else its word count.
      const chapters = (await listChapters(db, b.id)).filter((c) => c.isBody).map(toBookChapter);
      return {
        slug: b.slug,
        title: b.title,
        author: b.author,
        coverUrl: b.coverUrl,
        publicationYear: b.publicationYear,
        yearLabel: b.yearLabel,
        minutes: Math.max(
          1,
          minutesFrom(chapters, 0) ?? Math.round((b.wordCount ?? 0) / WORDS_PER_MINUTE),
        ),
      };
    }),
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
  const canonicalPath = query({ subject: filters.subject, sort: "awards", page: filters.page }, {});
  return [
    ...buildMeta({
      title: label,
      page: filters.page,
      description: `Browse ${count(result.total, "readable classic")} on Foxing. Filter by genre, era, and length.`,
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

const SORT_LABELS = {
  awards: "Award winners first",
  title: "A to Z",
  "year-desc": "Newest",
  "year-asc": "Oldest",
};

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
  const on = [
    filters.subject ? catalogRepo.genreLabel(filters.subject) : undefined,
    catalogRepo.resolveEra(filters.era)?.label,
    catalogRepo.resolveLength(filters.length)?.label,
    filters.sort === "awards" ? undefined : SORT_LABELS[filters.sort],
  ];

  return (
    <PageShell>
      <Container>
        <div className="cap-stack" data-gap="8">
          <PageHeader title="Books" />
          {discover ? <Discover {...discover} /> : null}

          <section id="books" className="cap-stack" data-gap="5">
            <h2 className="fx-head" data-size="block">
              {count(result.total, "book")}
            </h2>
            {/* Plain links, no client JS, fully cacheable. */}
            <Filters label="Filter and sort" on={on}>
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
                    {(["awards", "title", "year-desc", "year-asc"] as const).map((value) => (
                      <FacetLink
                        key={value}
                        active={filters.sort === value}
                        to={query(filters, {
                          sort: value === "awards" ? null : value,
                          page: null,
                        })}
                      >
                        {SORT_LABELS[value]}
                      </FacetLink>
                    ))}
                  </div>
                </div>
              </div>
            </Filters>
            {/* Outside the panel, which is shut: a reader with filters on, and maybe nothing found, sees the way out. */}
            {anyFilterSet ? (
              <Link
                to="/books"
                className="cap-text link self-start"
                data-size="small"
                data-face="ui"
              >
                Clear filters
              </Link>
            ) : null}

            {result.books.length === 0 ? (
              <EmptyState title="No books match those filters" />
            ) : (
              <div className="cap-stack" data-gap="8">
                <BookGrid six>
                  {result.books.map((b, i) => (
                    // Discover, when shown, fills the first screen, so the grid under it waits to be scrolled to.
                    <BookCard key={b.slug} book={b} position={discover ? undefined : i} />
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
