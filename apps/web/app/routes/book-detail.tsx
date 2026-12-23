import { preloads } from "@dustinedwards/site-runtime/preload";
import { renameRedirect } from "@dustinedwards/site-runtime/url";
import { useMyBook, useShelves } from "@foxing/client";
import { catalogRepo, views } from "@foxing/core";
import { ButtonLink, Link } from "capsomer/react/link";
import { BookCard, BookGrid } from "~/components/book-card";
import { BookShelvesPicker } from "~/components/book-shelves-picker";
import { BookStatusControl } from "~/components/book-status-control";
import { CoverImage } from "~/components/cover-image";
import { PageShell } from "~/components/page-shell";
import { Breadcrumbs, Button, Chip, Container, TagPill } from "~/components/ui";
import { sessionUserFromRequest } from "~/lib/auth.server";
import { coverAttributes } from "~/lib/images";
import { affiliateConfig, catalogPageHeaders, loaderBase } from "~/lib/loader.server";
import { render } from "@drdustinedwards/site-helpers/render/nomath";
import { jsonLd } from "@drdustinedwards/site-helpers/schema";
import { excerpt, htmlToText } from "@drdustinedwards/site-helpers/text";
import { markup } from "capsomer/behavior/trusted-html";
import { bookLd, buildMeta } from "~/lib/seo";
import { lazy, Suspense } from "react";
import { data } from "react-router";
import type { Route } from "./+types/book-detail";
import { signInHref } from "@dustinedwards/site-runtime/sign-in-path";
import "~/styles/prose.css";

// For signed-in readers only, and its own file, so the page a search engine and a signed-out visitor get does not carry it.
const ReadTogether = lazy(() => import("~/components/reads/read-together"));

async function textHtml(body: string | null): Promise<string | null> {
  if (!body) return null;
  const { html } = await render({ file: "book-text", body, resolveImage: async () => null });
  return html;
}

/** The LCP cover's preload for the Link header (Early Hints); none with a srcset or for a URL a Link header cannot carry. */
function coverLink(src: string | null): string {
  const attrs = src ? coverAttributes(src) : null;
  if (!attrs || attrs.srcset) return "";
  try {
    return preloads([{ href: attrs.src, as: "image" }]).header;
  } catch {
    return "";
  }
}

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, env } = loaderBase(context, request);
  const page = await views.bookPage(db, params.slug, affiliateConfig(env));
  if (!page) throw new Response("Not found", { status: 404 });
  if (page.book.slug !== params.slug) {
    // One 301 to the book's own address (renameRedirect), so each book keeps one URL.
    const canonical = page.book.slug;
    const moved = await renameRedirect(request, {
      prefix: "/books/",
      renames: (slug) => (slug === params.slug ? canonical : null),
    });
    throw moved ?? new Response("Not found", { status: 404 });
  }
  const { book, awards, related } = page;
  const readable = book.readable;
  const community = book.community;

  // Anonymous requests are edge-cached (this loader does not run), so this fires only for signed-in readers.
  const user = await sessionUserFromRequest(request, env);
  const userId = user?.id ?? null;
  const [myBook, shelves] = userId
    ? await Promise.all([views.myBook(db, userId, book.id), views.shelves(db, userId)])
    : [undefined, []];

  // The catalog's own description first, the generated one only where it was filler or empty.
  const [descriptionHtml, authorBio, readingOrder, similarBooks] = await Promise.all([
    textHtml(book.description ?? page.ai.description),
    textHtml(page.ai.authorBio),
    textHtml(page.ai.readingOrder),
    textHtml(page.ai.similarBooks),
  ]);

  const link = coverLink(book.coverUrl);
  return data(
    {
      community,
      // Listed reads of the book, a book club's among them.
      reads: page.reads.map((r) => ({
        to: `/reads/${r.slug ?? r.id}`,
        title: r.title,
        club: r.club?.name ?? null,
        seatsTaken: r.seatsTaken,
      })),
      readable,
      awards,
      related,
      signedIn: !!userId,
      myBook,
      shelves,
      bookId: book.id,
      loginHref: signInHref(`/books/${book.slug}`),
      buys: page.buys,
      descriptionHtml,
      notes: [
        { id: "author", title: `About ${book.author}`, html: authorBio },
        { id: "reading-order", title: "Reading order", html: readingOrder },
        { id: "similar", title: "If you like this", html: similarBooks },
      ].filter((n): n is { id: string; title: string; html: string } => n.html !== null),
      book: {
        slug: book.slug,
        title: book.title,
        author: book.author,
        authorSlug: book.authorSlug,
        description: descriptionHtml ? htmlToText(descriptionHtml) : null,
        coverUrl: book.coverUrl,
        publicationYear: book.publicationYear,
        language: book.language,
        wordCount: book.wordCount,
        subjects: book.subjects,
        isbn13: book.isbn13,
        publisher: book.publisher,
      },
    },
    link ? { headers: { Link: link } } : undefined,
  );
}

export const headers: Route.HeadersFunction = ({ loaderHeaders }) => {
  const link = loaderHeaders.get("Link");
  return { ...catalogPageHeaders(), ...(link ? { Link: link } : {}) };
};

export function meta({ loaderData: data, location }: Route.MetaArgs) {
  if (!data) return [{ title: "Book not found | Foxing" }];
  const { book, community } = data;
  const description =
    (book.description ? excerpt(book.description, 200) : null) ??
    `${book.title} by ${book.author} on Foxing. Read the classics and track your reading.`;
  return [
    ...buildMeta({
      title: `${book.title} by ${book.author}`,
      description,
      pathname: location.pathname,
      image: { url: `/og/book/${book.slug}`, width: 1200, height: 630, type: "image/png" },
      imageAlt: `${book.title} by ${book.author}`,
      type: "book",
      noindex: community,
    }),
    jsonLd(bookLd(book)),
  ];
}

function readingTime(words: number | null): string | null {
  if (!words) return null;
  const hours = words / (250 * 60);
  if (hours < 1) return `${Math.max(1, Math.round(words / 250))} min read`;
  return `${hours.toFixed(1)} hours`;
}

export default function BookDetail({ loaderData }: Route.ComponentProps) {
  const { book, awards, related, buys, readable, descriptionHtml, notes } = loaderData;
  const { signedIn, bookId, loginHref, reads } = loaderData;
  const mine = useMyBook(bookId, loaderData.myBook, signedIn).data;
  const shelves = useShelves(loaderData.shelves).data;
  const time = readingTime(book.wordCount);

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="9">
        <div className="cap-stack" data-gap="6">
          <Breadcrumbs
            trail={[
              { label: "Home", to: "/" },
              { label: "Books", to: "/books" },
              { label: book.title },
            ]}
          />

          <div className="fx-book-detail-grid">
            {/* Cover column (LCP). */}
            <div className="cap-stack fx-book-detail-box" data-gap="6">
              <div className="fx-book-detail-box-2">
                <CoverImage
                  src={book.coverUrl}
                  alt={`Cover of ${book.title} by ${book.author}`}
                  fallbackLabel={book.title}
                  priority
                  sizes="(min-width: 64rem) 260px, 60vw"
                />
              </div>
              <div className="fx-book-detail-stack" data-no-prefetch>
                {readable ? (
                  <Button to={`/read/${book.slug}`} variant="primary">
                    Read now
                  </Button>
                ) : null}
                <BookStatusControl
                  book={{
                    id: bookId,
                    slug: book.slug,
                    title: book.title,
                    author: book.author,
                    coverUrl: book.coverUrl,
                  }}
                  currentStatus={mine?.status ?? null}
                  signedIn={signedIn}
                  loginHref={loginHref}
                />
                {signedIn ? (
                  <BookShelvesPicker
                    bookId={bookId}
                    shelves={shelves}
                    memberOf={mine?.shelfIds ?? []}
                  />
                ) : null}
                <Button to={`/books/${book.slug}/talk`} variant="secondary">
                  Talk about this book
                </Button>
                {signedIn ? (
                  <Suspense fallback={null}>
                    <ReadTogether bookId={bookId} />
                  </Suspense>
                ) : null}
                {buys.map((b) => (
                  <ButtonLink
                    key={b.retailer}
                    href={b.url}
                    variant={b.retailer === "bookshop" ? "secondary" : "quiet"}
                    className={b.retailer === "bookshop" ? undefined : "fx-btn-ghost"}
                    away
                    newTab
                    sponsored={b.sponsored}
                  >
                    {b.retailer === "library" ? b.label : `Buy at ${b.label}`}
                  </ButtonLink>
                ))}
              </div>
            </div>

            {/* Detail column. */}
            <div className="cap-stack" data-gap="7">
              <div className="cap-stack" data-gap="6">
                <div className="cap-stack" data-gap="4">
                  <h1 className="fx-book-detail-title">{book.title}</h1>
                  <p className="fx-book-detail-text">
                    by{" "}
                    {book.authorSlug ? (
                      <Link to={`/authors/${book.authorSlug}`} className="link">
                        {book.author}
                      </Link>
                    ) : (
                      book.author
                    )}
                  </p>
                </div>

                <div className="fx-book-detail-row">
                  {book.publicationYear ? <Chip>{book.publicationYear}</Chip> : null}
                  {time ? <Chip>{time}</Chip> : null}
                  {book.publisher ? <Chip>{book.publisher}</Chip> : null}
                </div>

                {awards.length > 0 ? (
                  <div className="cap-card">
                    <ul className="fx-book-detail-stack-2">
                      {awards.map((a) => (
                        <li
                          key={`${a.awardSlug}-${a.year}`}
                          className="cap-text"
                          data-size="small"
                          data-face="ui"
                        >
                          <Link to={`/awards/${a.awardSlug}`} className="link">
                            {a.awardName}
                          </Link>
                          <span className="cap-text" data-tone="dim">
                            {a.year ? `, ${a.year}` : ""} · {a.distinction}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>

              {descriptionHtml ? (
                <div
                  className="cap-stack fx-book-detail-box-3"
                  data-gap="5"
                  dangerouslySetInnerHTML={markup(descriptionHtml)}
                />
              ) : null}

              {notes.length > 0 ? (
                <div className="fx-book-detail-notes">
                  {notes.map((n) => (
                    <details key={n.id}>
                      <summary className="fx-summary">{n.title}</summary>
                      <div className="article-prose" dangerouslySetInnerHTML={markup(n.html)} />
                    </details>
                  ))}
                </div>
              ) : null}

              {reads.length > 0 ? (
                <section className="cap-stack" data-gap="3">
                  <h2 className="fx-book-detail-title-2">Being read together</h2>
                  <ul className="fx-book-detail-stack-2">
                    {reads.map((r) => (
                      <li key={r.to} className="cap-text" data-size="small" data-face="ui">
                        <Link to={r.to} className="link">
                          {r.title}
                        </Link>
                        <span className="cap-text" data-tone="dim">
                          {r.club ? ` · ${r.club}` : ""} · {r.seatsTaken}{" "}
                          {r.seatsTaken === 1 ? "reader" : "readers"}
                        </span>
                      </li>
                    ))}
                    <li className="cap-text" data-size="small" data-face="ui">
                      <Link to={`/reads?q=${encodeURIComponent(book.title)}`} className="link">
                        Every read of this book
                      </Link>
                    </li>
                  </ul>
                </section>
              ) : null}

              {book.subjects.length > 0 ? (
                <div className="cap-stack" data-gap="4">
                  <div className="cap-cluster" data-gap="3">
                    {book.subjects.map((s) => (
                      <TagPill key={s} to={`/books?subject=${encodeURIComponent(s)}`}>
                        {catalogRepo.genreLabel(s)}
                      </TagPill>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {related.length > 0 ? (
          <section className="cap-stack" data-gap="6">
            <h2 className="fx-book-detail-title-2">More like this</h2>
            <BookGrid>
              {related.map((b) => (
                <BookCard key={b.slug} book={b} />
              ))}
            </BookGrid>
          </section>
        ) : null}
      </Container>
    </PageShell>
  );
}

export { ErrorBoundary } from "~/components/route-error";
