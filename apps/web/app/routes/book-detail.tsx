import { logEvent } from "@dustinedwards/site-runtime/log";
import { preloads } from "@dustinedwards/site-runtime/preload";
import { renameRedirect } from "@dustinedwards/site-runtime/url";
import { useMyBook, useShelves } from "@foxing/client";
import { bookDate, seriesText } from "@foxing/client/book-date";
import { readingTime, WORDS_PER_MINUTE } from "@foxing/client/read-words";
import { catalogRepo, type Db, finishedChapterIds, views } from "@foxing/core";
import { ButtonLink, Link } from "capsomer/react/link";
import { BookCard, BookGrid } from "~/components/book-card";
import { BookShelvesPicker } from "~/components/book-shelves-picker";
import { BookStatusControl } from "~/components/book-status-control";
import { CoverImage, wordFit } from "~/components/cover-image";
import { PageShell } from "~/components/page-shell";
import { ChapterBars } from "~/components/chapter-bars";
import { Button, Container } from "~/components/ui";
import { sessionUserFromRequest } from "~/lib/auth.server";
import { coverAttributes } from "~/lib/images";
import { affiliateConfig, catalogPageHeaders, loaderBase } from "~/lib/loader.server";
import { render } from "@drdustinedwards/site-helpers/render/nomath";
import { jsonLd } from "@drdustinedwards/site-helpers/schema";
import { excerpt, htmlToText, plural } from "@drdustinedwards/site-helpers/text";
import { markup } from "capsomer/behavior/trusted-html";
import { bookLd, buildMeta } from "~/lib/seo";
import { minutesFrom } from "~/lib/tonight";
import { bodyBars } from "~/lib/tonight.server";
import { type CSSProperties, Fragment, lazy, Suspense } from "react";
import { data } from "react-router";
import { readPath } from "~/lib/book-href";
import { buyPing, commissionNote } from "~/lib/buy-ping";
import { searchDescription } from "~/lib/search-description";
import type { Route } from "./+types/book-detail";
import { signInHref } from "@dustinedwards/site-runtime/sign-in-path";
import "~/styles/prose.css";
import "~/styles/book.css";

// For signed-in readers only, and its own file, so the page a search engine and a signed-out visitor get does not carry it.
const ReadTogether = lazy(() => import("~/components/reads/read-together"));
const BookProgress = lazy(() => import("~/components/book-progress"));

async function textHtml(body: string | null): Promise<string | null> {
  if (!body) return null;
  const { html } = await render({
    file: "book-text",
    body,
    resolveImage: async () => null,
    // The same output scan the Journal's render turns on: some of this text is a model's.
    options: { assertSafe: true },
  });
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

async function chapterBars(
  db: Db,
  bucket: R2Bucket | undefined,
  userId: string | null,
  row: catalogRepo.Book,
) {
  const chapters = await bodyBars(db, bucket, userId, row);
  return {
    chapters,
    read: userId && chapters.length ? await finishedChapterIds(db, userId, row.id) : [],
  };
}

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, env } = loaderBase(context, request);
  const row = await catalogRepo.getPublicBook(db, params.slug);
  if (!row) throw new Response("Not found", { status: 404 });
  const page = await views.bookFacts(db, row, affiliateConfig(env));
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

  // The chapters, their minutes, and the ones this reader has finished. A book with no text to count has none, and its page
  // says its length in words; so does one whose chapters could not be read.
  const { chapters, read } = await chapterBars(db, env.MEDIA, userId, row).catch(
    (error: unknown) => {
      logEvent("book_chapters_failed", { bookId: book.id, error }, { level: "error" });
      return { chapters: [], read: [] };
    },
  );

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
        to: readPath(r),
        title: r.title,
        club: r.club?.name ?? null,
        seatsTaken: r.seatsTaken,
      })),
      readable,
      chapters,
      read,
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
        // A book in no series has no order to read it in.
        {
          id: "reading-order",
          title: "Reading order",
          html: seriesText(book) ? readingOrder : null,
        },
        // The shelf of books like this one says it in covers; the written note stands in only where there is no shelf.
        {
          id: "similar",
          title: "If you like this",
          html: related.length > 0 ? null : similarBooks,
        },
      ].filter((n): n is { id: string; title: string; html: string } => n.html !== null),
      book: {
        slug: book.slug,
        title: book.title,
        author: book.author,
        authorSlug: book.authorSlug,
        description: descriptionHtml ? htmlToText(descriptionHtml) : null,
        coverUrl: book.coverUrl,
        coverHue: book.coverHue,
        publicationYear: book.publicationYear,
        yearLabel: book.yearLabel,
        series: seriesText(book),
        language: book.language,
        wordCount: book.wordCount,
        pageCount: book.pageCount,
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
  const { book, community, readable } = data;
  const byline = `${book.title} by ${book.author} on Foxing.`;
  const plain = `${byline}${readable ? " Read it in your browser." : ""}`;
  const description = (book.description ? excerpt(book.description, 200) : null) ?? plain;
  return [
    ...buildMeta({
      title: `${book.title} by ${book.author}`,
      description: searchDescription(description, plain, byline),
      socialDescription: description,
      pathname: location.pathname,
      image: {
        url: `/og/book/${book.slug}`,
        width: 1200,
        height: 630,
        type: "image/png",
      },
      imageAlt: `${book.title} by ${book.author}`,
      type: "book",
      noindex: community,
    }),
    jsonLd(bookLd(book)),
  ];
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "24 chapters. About 6 hours.": what there is to read, from the chapters, else from the word count. */
function facts(chapters: number, minutes: number | null, words: number | null) {
  const total = minutes ?? (words ? Math.round(words / WORDS_PER_MINUTE) : null);
  return [
    chapters > 1 ? plural(chapters, "chapter") : null,
    total ? capitalize(readingTime(total)) : null,
  ]
    .filter(Boolean)
    .map((part) => `${part}.`)
    .join(" ");
}

export default function BookDetail({ loaderData }: Route.ComponentProps) {
  const { book, awards, related, buys, readable, descriptionHtml, notes } = loaderData;
  const { signedIn, bookId, loginHref, reads, chapters } = loaderData;
  const mine = useMyBook(bookId, loaderData.myBook, signedIn).data;
  const shelves = useShelves(loaderData.shelves).data;
  const times = chapters.flatMap((c) => c.minutes ?? []);
  const year = bookDate(book);
  const note = commissionNote(buys);

  // Where to buy the book and its talk: beside the book for a visitor, whose side column holds nothing else, and
  // under the description for a reader, whose side column holds the shelf.
  const links = (
    <>
      {buys.length > 0 ? (
        <div className="fx-block fx-buys" data-no-prefetch>
          {buys.map((b) => (
            <ButtonLink
              key={b.retailer}
              href={b.url}
              ping={buyPing(b.retailer)}
              variant="secondary"
              away
              newTab
              sponsored={b.sponsored}
            >
              {b.retailer === "library" ? b.label : `Buy at ${b.label}`}
            </ButtonLink>
          ))}
          {note ? (
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              {note}
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="fx-block fx-aside" data-tone="quiet">
        <p>Talk about this book</p>
        <Button to={`/books/${book.slug}/talk`} variant="secondary">
          Join the talk
        </Button>
      </div>
    </>
  );
  return (
    <PageShell>
      {/* A cover with one clear color lends it to the header; any other stays on the ink. */}
      <section
        className="fx-ink fx-book-hero"
        style={
          book.coverHue == null ? undefined : ({ "--fx-cover-hue": book.coverHue } as CSSProperties)
        }
      >
        <div className="fx-wrap">
          <div className="fx-book-detail-head">
            {/* The LCP image. */}
            <CoverImage
              src={book.coverUrl}
              alt={`Cover of ${book.title} by ${book.author}`}
              fallbackLabel={book.title}
              priority
              sizes="(min-width: 80rem) 360px, (min-width: 64rem) 260px, 40vw"
            />
            <div className="cap-stack" data-gap="3">
              <h1 className="fx-book-detail-title" data-word={wordFit(book.title)}>
                {book.title}
              </h1>
              <p className="fx-book-detail-by">
                {book.authorSlug ? (
                  <Link to={`/authors/${book.authorSlug}`} className="link">
                    {book.author}
                  </Link>
                ) : (
                  book.author
                )}
              </p>
              {book.series ? <p className="fx-book-detail-text">{book.series}</p> : null}
              <p className="fx-book-detail-text">
                {/* A label says its own kind of date ("written 1838–1877"), so only a plain year takes the sentence. */}
                {book.yearLabel
                  ? // "c. 430 BC" keeps its small c.
                    // A bare range of years ("1827–1911") is when the pieces came out.
                    `${book.yearLabel.startsWith("c.") ? book.yearLabel : /^\d/.test(book.yearLabel) ? `Published ${book.yearLabel}` : capitalize(book.yearLabel)}. `
                  : year
                    ? `First published ${year}. `
                    : ""}
                {facts(chapters.length, minutesFrom(chapters, 0), book.wordCount)}
              </p>
              {book.subjects.length > 0 ? (
                <p className="cap-text fx-book-detail-genres" data-tone="muted">
                  {book.subjects.map((s, i) => (
                    <Fragment key={s}>
                      {i ? ", " : null}
                      <Link to={`/books?subject=${encodeURIComponent(s)}`}>
                        {catalogRepo.genreLabel(s)}
                      </Link>
                    </Fragment>
                  ))}
                </p>
              ) : null}
              <div className="cap-cluster" data-gap="3" data-no-prefetch>
                {readable ? (
                  <Button to={`/read/${book.slug}`} variant="primary" className="fx-book-hero-go">
                    {mine?.status === "reading" ? "Continue reading" : "Start reading"}
                  </Button>
                ) : null}
                {signedIn ? null : (
                  <ButtonLink to={loginHref} className="fx-book-hero-track">
                    Sign in to track
                  </ButtonLink>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
      <Container className="cap-stack" data-gap="9">
        <div className="cap-stack" data-gap="5">
          <div className="fx-book-detail-grid">
            <div className="cap-stack fx-book-detail-box" data-gap="4">
              {signedIn ? (
                <div className="fx-book-detail-stack" data-no-prefetch>
                  <BookStatusControl
                    segmented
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
                  {/* Foxing holds no text for this book, so the reader says where they are in their own copy. */}
                  {loaderData.community && mine?.status ? (
                    <Suspense fallback={null}>
                      <BookProgress
                        bookId={bookId}
                        title={book.title}
                        mine={mine}
                        pageCount={book.pageCount}
                      />
                    </Suspense>
                  ) : null}
                  {signedIn ? (
                    <BookShelvesPicker
                      bookId={bookId}
                      shelves={shelves}
                      memberOf={mine?.shelfIds ?? []}
                    />
                  ) : null}
                  {signedIn ? (
                    <Suspense fallback={null}>
                      <ReadTogether bookId={bookId} />
                    </Suspense>
                  ) : null}
                </div>
              ) : (
                links
              )}
            </div>

            <div className="cap-stack" data-gap="7">
              {times.length > 1 ? (
                <div className="cap-stack fx-block" data-gap="3">
                  <h2 className="fx-head" data-size="block">
                    Chapters
                  </h2>
                  <ChapterBars
                    chapters={chapters}
                    read={new Set(loaderData.read)}
                    label={`${plural(chapters.length, "chapter")}, from ${Math.min(...times)} to ${plural(Math.max(...times), "minute")} long`}
                  />
                  <p className="fx-bars-ends">
                    <span>Shortest chapter, {plural(Math.min(...times), "minute")}</span>
                    <span>Longest, {plural(Math.max(...times), "minute")}</span>
                  </p>
                </div>
              ) : null}

              {descriptionHtml || book.publisher ? (
                <div className="cap-stack fx-block" data-gap="5">
                  {descriptionHtml ? (
                    <div
                      className="cap-stack fx-book-detail-box-3"
                      data-gap="5"
                      dangerouslySetInnerHTML={markup(descriptionHtml)}
                    />
                  ) : null}
                  {book.publisher ? (
                    <p className="fx-small-dim">Published by {book.publisher}</p>
                  ) : null}
                </div>
              ) : null}

              {reads.length > 0 ? (
                <section className="cap-stack" data-gap="4">
                  <h2 className="fx-head" data-size="block">
                    Being read together
                  </h2>
                  <div className="fx-rows">
                    {reads.map((r) => (
                      <Link key={r.to} to={r.to} className="fx-row">
                        <span className="fx-row-main">
                          <strong>{r.title}</strong>
                          <small>
                            {r.club ? `${r.club}. ` : ""}
                            {plural(r.seatsTaken, "reader")}.
                          </small>
                        </span>
                      </Link>
                    ))}
                  </div>
                  <Link to={`/reads?book=${bookId}`} className="link">
                    Every read of this book
                  </Link>
                </section>
              ) : null}

              {signedIn ? links : null}

              {awards.length > 0 ? (
                <div className="cap-card">
                  <ul className="cap-stack" data-gap="3">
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
            </div>
          </div>
        </div>

        {related.length > 0 ? (
          <section className="cap-stack" data-gap="5">
            <h2 className="fx-head" data-size="block">
              More like this
            </h2>
            <BookGrid six>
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
