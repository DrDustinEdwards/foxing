import { catalogRepo, views } from "@foxing/core";
import { redirect } from "react-router";
import { Link } from "capsomer/react/link";
import { CoverImage } from "~/components/cover-image";
import { NoteDemo } from "~/components/note-demo";
import { PageShell } from "~/components/page-shell";
import { Button } from "~/components/ui";
import { sessionUserFromRequest } from "~/lib/auth.server";
import { isOpen } from "@foxing/client/not-open";
import { listingPageHeaders, loaderBase } from "~/lib/loader.server";
import { jsonLd } from "@drdustinedwards/site-helpers/schema";
import { buildMeta, foxingOrganizationLd, websiteLd } from "~/lib/seo";
import type { Route } from "./+types/marketing";
import "~/styles/marketing.css";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, env } = loaderBase(context, request);
  const user = await sessionUserFromRequest(request, env);
  if (user) throw redirect("/today");
  const [home, journal] = await Promise.all([
    views.home(db),
    catalogRepo.listPublishedPosts(db, { pageSize: 3 }),
  ]);
  return { ...home, posts: journal.posts };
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

export default function Home({ loaderData }: Route.ComponentProps) {
  const { pick, books, posts } = loaderData;
  const covers = [...(pick ? [pick.book] : []), ...books.filter((b) => b.slug !== pick?.book.slug)];

  return (
    <PageShell>
      <section className="fx-wrap fx-home-poster">
        <h1 className="fx-head" data-size="poster">
          Just Finish the Foxing Book
        </h1>
        <div className="fx-home-lead">
          <p>Classics, your own ebooks, and a book club that reads at your speed.</p>
          <div className="cap-cluster" data-gap="3">
            <Button to="/books">Start reading</Button>
            <Button to="/import" variant="secondary">
              Bring your Goodreads list
            </Button>
          </div>
        </div>
        <ul className="fx-home-covers">
          {covers.slice(0, 6).map((b, i) => (
            <li key={b.slug}>
              <Link to={`/books/${b.slug}`}>
                <CoverImage
                  src={b.coverUrl}
                  alt={`${b.title} by ${b.author}`}
                  fallbackLabel={b.title}
                  priority={i === 0}
                  eager
                  sizes="(min-width: 64rem) 220px, 30vw"
                />
              </Link>
            </li>
          ))}
        </ul>
        {pick?.source === "botm" && isOpen("book-of-the-month") ? (
          <p className="fx-small-dim">
            Book of the Month: {pick.book.title}.{" "}
            <Link to="/book-of-the-month" className="link">
              Why this book
            </Link>
          </p>
        ) : null}
      </section>

      <section className="fx-band" data-tone="surface">
        <div className="fx-wrap fx-home-split" data-align="start">
          <div className="cap-stack" data-gap="5">
            <h2 className="fx-head">Nobody spoils chapter 12.</h2>
            <p>
              Your friends write in the margins as they read. Each note stays shut until you reach
              its chapter, so the group chat is finally safe to open.
            </p>
            <p className="cap-muted">Go on, drag yourself to chapter 12 and see what Priya said.</p>
          </div>
          <NoteDemo />
        </div>
      </section>

      <section className="fx-band fx-fox">
        <div className="fx-wrap fx-home-split">
          <img
            src="/home/harvest.webp"
            srcSet="/home/harvest-400.webp 400w, /home/harvest.webp 600w"
            sizes="(min-width: 64rem) 600px, 92vw"
            alt="Bruegel's harvesters resting under a tree"
            width={600}
            height={442}
            loading="lazy"
            decoding="async"
          />
          <div className="cap-stack" data-gap="5" data-align="start">
            <h2 className="fx-head">Nobody finishes Middlemarch alone.</h2>
            <p>Start a club with a few friends, or join one that is starting.</p>
            <Button to="/reads" variant="secondary">
              See what is starting
            </Button>
          </div>
        </div>
      </section>

      {isOpen("write") ? (
        <section className="fx-band fx-ink">
          <div className="fx-wrap fx-home-split">
            <div className="cap-stack" data-gap="5" data-align="start">
              <h2 className="fx-head">Just write the foxing chapter.</h2>
              <p>
                Writers release a book one chapter at a time, to readers who are waiting for it.
              </p>
              <Button to="/write">Open a writer's desk</Button>
            </div>
            <img
              src="/home/flowers.webp"
              srcSet="/home/flowers-400.webp 400w, /home/flowers.webp 600w"
              sizes="(min-width: 64rem) 600px, 92vw"
              alt="Degas: a woman sitting beside a large vase of flowers"
              width={600}
              height={488}
              loading="lazy"
              decoding="async"
            />
          </div>
        </section>
      ) : null}

      <div className="fx-wrap cap-stack fx-home-after" data-gap="6">
        {posts.length > 0 ? (
          <section className="cap-stack" data-gap="4">
            <h2 className="fx-head" data-size="block">
              From the Journal
            </h2>
            <div className="fx-rows">
              {posts.map((p) => (
                <Link key={p.slug} to={`/journal/${p.slug}`} className="fx-row">
                  <span className="fx-row-main">
                    <strong>{p.title}</strong>
                    {p.excerpt ? <small>{p.excerpt}</small> : null}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        ) : null}
        <p className="fx-small-dim">
          Paintings on this page are public domain, from The Metropolitan Museum of Art.
        </p>
      </div>
    </PageShell>
  );
}
