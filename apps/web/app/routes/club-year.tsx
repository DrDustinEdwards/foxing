// A book club's year: what it read, how much it met and talked, and what stood out. Nobody is ranked. A plain page with no script.
import { views } from "@foxing/core";
import { Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { Container } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { gated, seatViewer } from "~/lib/read-talk.server";
import { noindexPageMeta } from "~/lib/seo";
import { plural } from "@drdustinedwards/site-helpers/text";
import type { Route } from "./+types/club-year";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, viewerId } = await seatViewer(context.get(cloudflareContext).env, request);
  const thisYear = new Date().getUTCFullYear();
  const year = params.year ? Number(params.year) : thisYear;
  if (!Number.isInteger(year) || year < 2000 || year > thisYear)
    throw new Response("Not found", { status: 404 });
  const page = await gated(() => views.clubYear(db, viewerId, params.slug, year));
  return { page, thisYear };
}

export function meta({ loaderData }: Route.MetaArgs) {
  const page = loaderData?.page;
  return noindexPageMeta(page ? `${page.club.name} in ${page.year} | Foxing` : "Foxing");
}

export default function ClubYear({ loaderData }: Route.ComponentProps) {
  const { page, thisYear } = loaderData;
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
            {[
              plural(page.books.length, "book"),
              plural(page.meetings, "meeting"),
              plural(page.posts, "post"),
              plural(page.notes, "shared note"),
              plural(page.members, "member"),
            ].join(" · ")}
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
                <li key={book.id} className="cap-text" data-face="ui">
                  <Link to={`/reads/${read.slug ?? ""}`} className="fx-club-thread-link">
                    {book.title}
                  </Link>
                  {book.author ? ` by ${book.author}` : ""}
                  {finished ? "" : " (still reading)"}
                  {" · "}
                  <Link to={`/reads/${read.slug ?? ""}/keepsake`} className="fx-club-thread-link">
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
                  {quote.bookTitle}, {quote.chapterTitle} · shared by {quote.by} ·{" "}
                  {plural(quote.likes, "like")}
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
                to={`/reads/${page.mostArgued.readSlug ?? ""}/chapters/${page.mostArgued.chapterId}`}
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
              <Link to={`${home}/t/${page.longestThread.id}`} className="fx-club-thread-link">
                {page.longestThread.title}
              </Link>{" "}
              · {plural(page.longestThread.posts, "post")}
            </p>
          </section>
        ) : null}

        <p className="cap-text" data-size="small" data-face="ui" data-print="hide">
          <Link to={`${home}/year/${page.year - 1}`} className="fx-club-thread-link">
            {page.year - 1}
          </Link>
          {page.year < thisYear ? (
            <>
              {" · "}
              <Link to={`${home}/year/${page.year + 1}`} className="fx-club-thread-link">
                {page.year + 1}
              </Link>
            </>
          ) : null}
        </p>
      </Container>
    </PageShell>
  );
}
