import { catalogRepo, views } from "@foxing/core";
import { redirect } from "react-router";
import { Link } from "capsomer/react/link";
import { CoverImage, CoverPicture } from "~/components/cover-image";
import { NoteDemo } from "~/components/note-demo";
import { PageShell } from "~/components/page-shell";
import { TailBookmark } from "~/components/tail";
import { Button } from "~/components/ui";
import { Wordmark } from "~/components/wordmark";
import { sessionUserFromRequest } from "~/lib/auth.server";
import { listingPageHeaders, loaderBase } from "~/lib/loader.server";
import { jsonLd } from "@drdustinedwards/site-helpers/schema";
import { buildMeta, foxingOrganizationLd, websiteLd } from "~/lib/seo";
import type { Route } from "./+types/marketing";
import "~/styles/marketing.css";
import "~/styles/home.css";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, env } = loaderBase(context, request);
  const user = await sessionUserFromRequest(request, env);
  if (user) throw redirect("/today");
  const [home, journal] = await Promise.all([
    views.home(db),
    catalogRepo.listPublishedPosts(db, { pageSize: 3 }),
  ]);
  // A story wears the painting on the book it is about, as it does in the Journal.
  const about = await catalogRepo.postBooks(
    db,
    journal.posts.map((p) => p.slug),
  );
  return { ...home, posts: journal.posts, about: Object.fromEntries(about) };
}

export const headers = listingPageHeaders;

export function meta({ location }: Route.MetaArgs) {
  return [
    ...buildMeta({
      title: "Foxing: find, read, and keep track of books",
      description:
        "Foxing is a home for readers: find your next book, read the classics in your browser, track what you finish, and follow friends.",
      pathname: location.pathname,
    }),
    jsonLd(websiteLd()),
    jsonLd(foxingOrganizationLd()),
  ];
}

/** An example evening on the home page: chapter 9 of 24, the eight before it read. No reader's own. */
const EVENING = { chapters: 24, read: 8 };

export default function Home({ loaderData }: Route.ComponentProps) {
  const { pick, books, posts, about, total } = loaderData;
  const covers = [...(pick ? [pick.book] : []), ...books.filter((b) => b.slug !== pick?.book.slug)];
  const tonight = covers[0];
  // The catalog's size to the hundred below, so the line stays true as books are added.
  const hundreds = Math.floor(total / 100) * 100;

  return (
    <PageShell>
      <section className="fx-fox fx-home-hero">
        <div className="fx-home-lead">
          <h1 className="fx-head" data-size="poster">
            Just finish the <Wordmark tone="white" label="Foxing" fetchPriority="high" /> book.
          </h1>
          <p>
            Classics, your own ebooks, and a book club that reads at your speed. Free to read, with
            no account needed.
          </p>
          <div className="cap-cluster" data-gap="3">
            <Button to="/books">Start reading</Button>
            <Button to="/import" variant="secondary">
              Bring your Goodreads list
            </Button>
          </div>
        </div>
        <TailBookmark />
      </section>

      <section className="fx-wrap fx-home-split fx-home-part">
        <div className="cap-stack" data-gap="5">
          <h2 className="fx-head">Your next chapter takes 14 minutes</h2>
          <p className="fx-home-say">
            Foxing opens on your next chapter and tells you how long it runs. A long book turns into
            short evenings.
          </p>
        </div>
        {tonight ? (
          <figure className="fx-block fx-home-evening">
            <CoverImage
              src={tonight.coverUrl}
              alt=""
              fallbackLabel={tonight.title}
              use="coverThumb"
              sizes="(min-width: 40rem) 130px, 6rem"
              eager
            />
            <div className="cap-stack" data-gap="3">
              <p className="fx-home-evening-now">
                Chapter {EVENING.read + 1}
                <span>14 minutes</span>
              </p>
              <p className="fx-book-title">{tonight.title}</p>
              <div
                className="fx-strip"
                role="img"
                aria-label={`${EVENING.read} of ${EVENING.chapters} chapters read`}
              >
                {Array.from({ length: EVENING.chapters }, (_, i) => (
                  <i
                    key={i}
                    data-state={i < EVENING.read ? "read" : i === EVENING.read ? "now" : undefined}
                  />
                ))}
              </div>
            </div>
          </figure>
        ) : null}
      </section>

      <section className="fx-ink fx-home-club">
        <NoteDemo />
        <div className="cap-stack" data-gap="5" data-align="start">
          <h2 className="fx-head">Nobody spoils chapter 12</h2>
          <p className="fx-home-say">
            Friends write in the margins as they read. Each note stays shut until you finish its
            chapter, so the group chat is safe to open.
          </p>
          <Button to="/clubs/new">Start a book club</Button>
        </div>
      </section>

      <section className="fx-wrap cap-stack fx-home-part" data-gap="7">
        <div className="cap-spread" data-align="end">
          <h2 className="fx-head">
            {hundreds ? `Over ${hundreds.toLocaleString("en-US")} classics` : "Classics"}, and your
            own ebooks too
          </h2>
          <Button to="/books" variant="secondary">
            Browse the books
          </Button>
        </div>
        <ul className="fx-home-covers">
          {covers.slice(0, 6).map((b) => (
            <li key={b.slug}>
              <Link to={`/books/${b.slug}`} className="cap-stack" data-gap="2">
                <CoverImage
                  src={b.coverUrl}
                  alt=""
                  fallbackLabel={b.title}
                  sizes="(min-width: 64rem) 190px, (min-width: 40rem) 30vw, 45vw"
                />
                <span className="fx-book-title">{b.title}</span>
                <span className="fx-small-dim">{b.author}</span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="fx-home-split" data-align="start">
          <div className="cap-stack" data-gap="2">
            <h3 className="cap-title" data-size="4">
              Add an ebook you own
            </h3>
            <p>EPUB and Kindle files without locks open in Foxing. They stay private to you.</p>
          </div>
          <div className="cap-stack" data-gap="2">
            <h3 className="cap-title" data-size="4">
              Bring your list with you
            </h3>
            <p>Goodreads and StoryGraph exports come in with your shelves, dates, and ratings.</p>
          </div>
        </div>
      </section>

      <section className="fx-wrap fx-home-split fx-home-part">
        <blockquote className="fx-home-passage">
          <p>
            Vanity and pride are different things, though the words are often used synonymously.
          </p>
          <p>
            <mark>A person may be proud without being vain.</mark> Pride relates more to our opinion
            of ourselves, vanity to what we would have others think of us.
          </p>
        </blockquote>
        <div className="cap-stack" data-gap="5">
          <h2 className="fx-head">Which line kept you up?</h2>
          <p className="fx-home-say">
            Highlight it, look up a word, and keep it in your commonplace book. Bring it to book
            club when you are ready.
          </p>
        </div>
      </section>

      {posts.length > 0 ? (
        <section className="fx-wrap cap-stack fx-home-part" data-gap="4">
          <h2 className="fx-head" data-size="block">
            From the Journal
          </h2>
          <div className="fx-home-journal">
            {posts.map((p) => (
              <Link key={p.slug} to={`/journal/${p.slug}`} className="fx-block">
                {about[p.slug] ? (
                  <CoverPicture
                    src={about[p.slug].coverUrl}
                    alt=""
                    use="coverThumb"
                    sizes="5.5rem"
                  />
                ) : null}
                <div>
                  <strong>{p.title}</strong>
                  {p.excerpt ? (
                    <span className="cap-clamp" data-lines="3">
                      {p.excerpt}
                    </span>
                  ) : null}
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <section className="fx-fox fx-home-close">
        <div className="fx-wrap cap-stack" data-gap="6">
          <h2 className="fx-head">Pick your first book</h2>
          <div className="cap-cluster" data-gap="3">
            <Button to="/books">Start reading</Button>
            <Button to="/import" variant="secondary">
              Bring your Goodreads list
            </Button>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
