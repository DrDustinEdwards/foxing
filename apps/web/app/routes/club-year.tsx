// A book club's year: what it read, how much it met and talked, and what stood out. Nobody is ranked. A plain page with no script.
import { likedLine, yearLine } from "@foxing/client/talk-words";
import { views } from "@foxing/core";
import { Link } from "capsomer/react/link";
import { Fragment } from "react";
import { PageShell } from "~/components/page-shell";
import { Container } from "~/components/ui";
import { yearParam } from "~/lib/loader.server";
import { gated, seatViewer } from "~/lib/read-talk.server";
import { noindexPageMeta } from "~/lib/seo";
import { plural } from "@drdustinedwards/site-helpers/text";
import type { Route } from "./+types/club-year";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, viewerId } = await seatViewer(context, request);
  const year = yearParam(params.year);
  return gated(() => views.clubYear(db, viewerId, params.slug, year));
}

export function meta({ loaderData: page }: Route.MetaArgs) {
  return noindexPageMeta(page ? `${page.club.name} in ${page.year} | Foxing` : "Foxing");
}

export default function ClubYear({ loaderData: page }: Route.ComponentProps) {
  const home = `/clubs/${page.club.slug ?? page.club.id}`;
  const quote = page.bestQuote;
  const quiet = page.books.length + page.meetings + page.posts + page.notes === 0;
  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-stack" data-gap="4">
          <p data-print="hide">
            <Link to={home} className="fx-club-thread-link">
              &larr; {page.club.name}
            </Link>
          </p>
          <h1 className="fx-club-thread-title">
            {page.club.name} in {page.year}
          </h1>
          <p className="cap-text" data-face="ui">
            {yearLine(page)}
          </p>
        </div>

        {quiet ? (
          <p className="cap-text" data-tone="dim">
            Nothing from this year yet.
          </p>
        ) : null}

        {page.books.length > 0 ? (
          <section className="cap-stack" data-gap="4">
            <h2 className="cap-title" data-size="3">
              What we read
            </h2>
            <ul className="cap-stack" data-gap="2">
              {page.books.map(({ read, book, finished }) => (
                <li key={read.id} className="cap-text" data-face="ui">
                  <Link to={`/reads/${read.slug ?? read.id}`} className="fx-club-thread-link">
                    {book.title}
                  </Link>
                  {book.author ? ` by ${book.author}` : ""}
                  {finished ? "" : " (still reading)"}
                  {" · "}
                  <Link
                    to={`/reads/${read.slug ?? read.id}/keepsake`}
                    className="fx-club-thread-link"
                  >
                    Our copy
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {quote ? (
          <section className="cap-stack" data-gap="4">
            <h2 className="cap-title" data-size="3">
              The line we liked most
            </h2>
            {quote.hidden ? (
              <p className="cap-text" data-tone="dim">
                It is in a chapter you have not finished yet. It will be here when you have.
              </p>
            ) : (
              <>
                <blockquote className="fx-keepsake-quote">{quote.quote}</blockquote>
                <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                  {likedLine(quote)}
                </p>
              </>
            )}
          </section>
        ) : null}

        {page.mostArgued ? (
          <section className="cap-stack" data-gap="4">
            <h2 className="cap-title" data-size="3">
              The chapter we talked about most
            </h2>
            <p className="cap-text" data-face="ui">
              <Link
                to={`/reads/${page.mostArgued.readId}/chapters/${page.mostArgued.chapterId}`}
                className="fx-club-thread-link"
              >
                {page.mostArgued.chapterTitle}
              </Link>
              {page.mostArgued.bookTitle ? ` of ${page.mostArgued.bookTitle}` : ""} ·{" "}
              {plural(page.mostArgued.posts, "post")}
            </p>
          </section>
        ) : null}

        {page.longestThread ? (
          <section className="cap-stack" data-gap="4">
            <h2 className="cap-title" data-size="3">
              Our longest thread
            </h2>
            <p className="cap-text" data-face="ui">
              <Link
                to={`/reads/${page.club.slug ?? page.club.id}/t/${page.longestThread.id}`}
                className="fx-club-thread-link"
              >
                {page.longestThread.title}
              </Link>{" "}
              · {plural(page.longestThread.posts, "post")}
            </p>
          </section>
        ) : null}

        <p className="cap-text" data-size="small" data-face="ui" data-print="hide">
          {[page.year - 1, page.year + 1]
            .filter((year) => year >= page.firstYear && year <= page.thisYear)
            .map((year, i) => (
              <Fragment key={year}>
                {i > 0 ? " · " : null}
                <Link to={`${home}/year/${year}`} className="fx-club-thread-link">
                  {year}
                </Link>
              </Fragment>
            ))}
        </p>
      </Container>
    </PageShell>
  );
}
