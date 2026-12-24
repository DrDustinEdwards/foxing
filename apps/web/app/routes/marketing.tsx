import { catalogRepo, views } from "@foxing/core";
import { PLUS_PRICING, TRIAL_DAYS } from "@foxing/core/billing/config";
import { money } from "@foxing/client/read-words";
import { Avatar } from "capsomer/react/avatar";
import "capsomer/avatar.css";
import { redirect } from "react-router";
import { Link } from "capsomer/react/link";
import { CoverImage } from "~/components/cover-image";
import { PageShell } from "~/components/page-shell";
import { Button } from "~/components/ui";
import { sessionUserFromRequest } from "~/lib/auth.server";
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
        "Foxing is a home for readers: find your next book, read the classics free in your browser, track what you finish, and follow friends.",
      pathname: location.pathname,
    }),
    jsonLd(websiteLd()),
    jsonLd(foxingOrganizationLd()),
  ];
}

// An example club, drawn to show what a note does; no reader on Foxing is in it.
const BARS = [5, 4, 5, 4, 6, 6, 6, 6, 5, 6, 5, 8, 5, 5, 5, 5, 6, 7, 5, 6, 10, 9, 9, 4];
const READERS: Record<number, string> = {
  5: "Jo",
  7: "Nora",
  10: "Maya",
  13: "Priya",
};
const NOTES = [
  ["Jo", "chapter 1", "Sir Walter reads his own entry in the Baronetage for fun. I know this man."],
  [
    "Maya",
    "chapter 4",
    "Eight years ago she was nineteen and they talked her out of him. I am already furious.",
  ],
  [
    "Priya",
    "chapter 7",
    "He says she is so altered he would not have known her. And Mary tells her.",
  ],
] as const;

export default function Home({ loaderData }: Route.ComponentProps) {
  const { pick, books, posts } = loaderData;
  const covers = [...(pick ? [pick.book] : []), ...books.filter((b) => b.slug !== pick?.book.slug)];

  return (
    <PageShell>
      <section className="fx-wrap fx-home-poster">
        <h1 className="fx-head" data-size="poster">
          Just finish the foxing book.
        </h1>
        <div className="fx-home-lead">
          <p>Free classics, your own ebooks, and a book club that reads at your speed.</p>
          <div className="cap-cluster" data-gap="3">
            <Button to="/signup">Start reading free</Button>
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
        {pick?.source === "botm" ? (
          <p className="fx-small-dim">
            Book of the Month: {pick.book.title}.{" "}
            <Link to="/book-of-the-month" className="link">
              Why this book
            </Link>
          </p>
        ) : null}
      </section>

      <section className="fx-band" data-tone="surface">
        <div className="fx-wrap fx-home-split">
          <div className="cap-stack" data-gap="5">
            <h2 className="fx-head">Nobody spoils chapter 12.</h2>
            <p>
              Your friends write in the margins as they read. Each note stays shut until you reach
              its chapter, so the group chat is finally safe to open.
            </p>
          </div>
          <figure className="cap-stack fx-block fx-home-demo" data-tone="quiet" data-gap="4">
            <figcaption className="fx-small-dim">An example club, at chapter 8.</figcaption>
            <div
              className="fx-bars"
              data-people
              role="img"
              aria-label="8 of 24 chapters read, with three friends further along or behind"
            >
              {BARS.map((h, i) => (
                <span key={i}>
                  {READERS[i] ? <Avatar name={READERS[i]} size="sm" /> : null}
                  <i data-h={h} data-state={i < 8 ? "read" : undefined} />
                </span>
              ))}
            </div>
            {NOTES.map(([who, where, said]) => (
              <div key={who} className="fx-row">
                <Avatar name={who} />
                <span className="fx-row-main">
                  <small>
                    {who}, {where}
                  </small>
                  <span>{said}</span>
                </span>
              </div>
            ))}
            <p>
              <strong>3 more notes are ahead of you. They open as you read.</strong>
            </p>
          </figure>
        </div>
      </section>

      <section className="fx-band fx-fox">
        <div className="fx-wrap fx-home-split">
          <img
            src="/home/harvest.webp"
            alt="Bruegel's harvesters resting under a tree"
            width={600}
            height={442}
            loading="lazy"
          />
          <div className="cap-stack" data-gap="5" data-align="start">
            <h2 className="fx-head">Nobody finishes Middlemarch alone.</h2>
            <p>Start a club with a few friends, or join one that is starting. Clubs are free.</p>
            <Button to="/reads" variant="secondary">
              See what is starting
            </Button>
          </div>
        </div>
      </section>

      <section className="fx-band fx-ink">
        <div className="fx-wrap fx-home-split">
          <div className="cap-stack" data-gap="5" data-align="start">
            <h2 className="fx-head">Just write the foxing chapter.</h2>
            <p>Writers release a book one chapter at a time, to readers who are waiting for it.</p>
            <Button to="/write">Open a writer's desk</Button>
          </div>
          <img
            src="/home/flowers.webp"
            alt="Degas: a woman sitting beside a large vase of flowers"
            width={600}
            height={488}
            loading="lazy"
          />
        </div>
      </section>

      <section className="fx-band">
        <div className="fx-wrap cap-stack" data-gap="6">
          <h2 className="fx-head">Reading is free. All of it.</h2>
          <div className="fx-home-split">
            <div className="cap-stack" data-gap="4">
              <h3 className="fx-head">$0</h3>
              <ul>
                <li>Every classic, and any ebook you own</li>
                <li>Tracking, shelves, and your reading week</li>
                <li>Notes, friends, and free book clubs</li>
                <li>Your Goodreads or StoryGraph list, imported</li>
              </ul>
            </div>
            <div className="cap-stack" data-gap="4" data-align="start">
              <h3 className="fx-head">Plus, {money(PLUS_PRICING.monthlyCents, "usd")} a month</h3>
              <p>
                Or {money(PLUS_PRICING.annualCents, "usd")} a year, with {TRIAL_DAYS} days free. AI
                that explains the hard sentence and who that cousin is again. It never writes for
                you.
              </p>
              <Link to="/features" className="link">
                Everything Foxing does
              </Link>
            </div>
          </div>
        </div>
      </section>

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
