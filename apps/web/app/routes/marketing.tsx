import { formatCount } from "@drdustinedwards/site-helpers/text";
import { catalogRepo } from "@foxing/core";
import { redirect } from "react-router";
import { CtaBand } from "capsomer/react/cta-band";
import { Hero } from "capsomer/react/hero";
import { Link } from "capsomer/react/link";
import "capsomer/hero.css";
import "capsomer/cta-band.css";
import { BookCard, BookGrid } from "~/components/book-card";
import { CoverImage } from "~/components/cover-image";
import { PageShell } from "~/components/page-shell";
import { SearchBox } from "~/components/search-box";
import { Button, Container, EntityCard } from "~/components/ui";
import { sessionUserFromRequest } from "~/lib/auth.server";
import { listingPageHeaders, loaderBase } from "~/lib/loader.server";
import { jsonLd } from "@drdustinedwards/site-helpers/schema";
import { buildMeta, foxingOrganizationLd, websiteLd } from "~/lib/seo";
import type { Route } from "./+types/marketing";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, env } = loaderBase(context, request);
  const user = await sessionUserFromRequest(request, env);
  if (user) throw redirect("/today");
  const [pick, browse, journal] = await Promise.all([
    catalogRepo.getTodaysPick(db),
    catalogRepo.listBooks(db, { sort: "title", pageSize: 10 }),
    catalogRepo.listPublishedPosts(db, { pageSize: 3 }),
  ]);
  return { pick, books: browse.books, total: browse.total, posts: journal.posts };
}

export const headers = listingPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return [
    ...buildMeta({
      title: "Foxing: read books together",
      description:
        "Foxing is where books get read together: start a group around one book, read it free in your browser, and talk about it as you go.",
      pathname: location.pathname,
    }),
    jsonLd(websiteLd()),
    jsonLd(foxingOrganizationLd()),
  ];
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { pick, books, total, posts } = loaderData;

  return (
    <PageShell>
      <div className="cap-stack" data-gap="9">
        {/* Hero */}
        <Container className="py-6">
          <Hero
            align="center"
            title="Read a book together."
            lead={`Start a group around one book, invite people with a link, and talk about it as you read. ${formatCount(total)} classics, free to read.`}
            actions={
              <>
                <div className="fx-hero-search">
                  <SearchBox />
                </div>
                <Button to="/signup">Join free</Button>
                <Button to="/books" variant="secondary">
                  Browse the library
                </Button>
              </>
            }
          />
        </Container>

        <ValueProps total={total} />

        {/* Today's Pick: a published Book of the Month, or a staff pick. */}
        {pick ? (
          <Container>
            <article className="cap-card fx-pick">
              <div className="fx-pick-cover">
                <Link to={`/books/${pick.book.slug}`}>
                  <CoverImage
                    src={pick.book.coverUrl}
                    alt={`${pick.book.title} by ${pick.book.author}`}
                    fallbackLabel={pick.book.title}
                    sizes="160px"
                  />
                </Link>
              </div>
              <div className="cap-stack" data-gap="3">
                <p className="cap-meta">
                  {pick.source === "botm" ? "Book of the Month" : "Today's Pick"}
                </p>
                <h2 className="cap-title" data-size="3">
                  <Link to={`/books/${pick.book.slug}`} className="hover-accent">
                    {pick.book.title}
                  </Link>
                </h2>
                <p className="cap-text" data-tone="muted" data-face="ui">
                  {pick.book.author}
                </p>
                {pick.note ? (
                  <p className="cap-text cap-clamp" data-tone="muted">
                    {pick.note}
                  </p>
                ) : null}
                {pick.source === "botm" ? (
                  <Link
                    to="/book-of-the-month"
                    className="cap-text link"
                    data-size="small"
                    data-face="ui"
                  >
                    Why this book
                  </Link>
                ) : null}
              </div>
            </article>
          </Container>
        ) : null}

        {/* From the shelves */}
        <Container className="cap-stack" data-gap="6">
          <div className="cap-spread" data-gap="4" data-align="end">
            <h2 className="cap-title" data-size="3">
              From the shelves
            </h2>
            <Link to="/books" className="cap-text link" data-size="small" data-face="ui">
              See all
            </Link>
          </div>
          <BookGrid>
            {/* Below the fold at every width, so none of these covers is fetched first. */}
            {books.slice(0, 10).map((b) => (
              <BookCard key={b.slug} book={b} />
            ))}
          </BookGrid>
        </Container>

        {/* From the Journal */}
        {posts.length > 0 ? (
          <Container className="cap-stack" data-gap="6">
            <div className="cap-spread" data-gap="4" data-align="end">
              <h2 className="cap-title" data-size="3">
                From the Journal
              </h2>
              <Link to="/journal" className="cap-text link" data-size="small" data-face="ui">
                All essays
              </Link>
            </div>
            <div className="cap-grid" data-cols="3" data-gap="5">
              {posts.map((p) => (
                <EntityCard key={p.slug} to={`/journal/${p.slug}`}>
                  <h3 className="cap-title" data-size="5">
                    {p.title}
                  </h3>
                  {p.excerpt ? (
                    <p className="cap-text cap-clamp" data-tone="muted" data-lines="3">
                      {p.excerpt}
                    </p>
                  ) : null}
                </EntityCard>
              ))}
            </div>
          </Container>
        ) : null}
      </div>

      {/* The band brings its own top margin (Capsomer cta-band), so it sits after the stack.
          App / get-started. The mobile apps are not shipping yet, so the CTA joins on
          web rather than linking dead store pages. Swap in store badges when mobile
          ships. */}
      <Container>
        <CtaBand
          title="Join free. iOS and Android apps are on the way."
          actions={
            <>
              <Button to="/signup">Join free on web</Button>
              <Button to="/books" variant="secondary">
                Browse the library
              </Button>
            </>
          }
        />
      </Container>
    </PageShell>
  );
}

function BookOpenIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 6c-1.8-1.4-4-2-6.5-2v13c2.5 0 4.7.6 6.5 2m0-13c1.8-1.4 4-2 6.5-2v13c-2.5 0-4.7.6-6.5 2m0-13v13"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ShelfIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 4v16M20 4v16M4 12h16M7 4v8M11 4v8M15 4v8M17 4v8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PeopleIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-5.5 8a5.5 5.5 0 0 1 11 0M16 11a2.5 2.5 0 1 0-1-4.8M17 14.5a4.5 4.5 0 0 1 3.5 4.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ValueProps({ total }: { total: number }) {
  return (
    <Container>
      <div className="fx-values">
        <ValueColumn icon={<PeopleIcon />} heading="Read together.">
          Start a group around one book and invite people with a link. Leave notes in the margin for
          each other and talk it over as you go.
        </ValueColumn>
        <ValueColumn icon={<BookOpenIcon />} heading={`${formatCount(total)} classic books, free.`}>
          Public domain literature, properly formatted for reading on the web. No subscription, no
          paywall, no account required to open a book.
        </ValueColumn>
        <ValueColumn icon={<ShelfIcon />} heading="Keep the record.">
          Mark what you're reading, finished, or paused. Set a reading goal, keep a diary, and save
          the passages that stay with you.
        </ValueColumn>
      </div>
    </Container>
  );
}

function ValueColumn({
  icon,
  heading,
  children,
}: {
  icon: React.ReactNode;
  heading: string;
  children: React.ReactNode;
}) {
  return (
    <div className="cap-stack" data-gap="4">
      <span className="fx-mark">{icon}</span>
      <h2 className="cap-title" data-size="5">
        {heading}
      </h2>
      <p className="cap-text" data-tone="muted">
        {children}
      </p>
    </div>
  );
}
