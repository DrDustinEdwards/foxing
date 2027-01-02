import { CoverImage } from "~/components/cover-image";
import { useMyBookClubs, useRestoreBookClub } from "@foxing/client/book-clubs";
import { count, personName } from "@foxing/client/read-words";
import { views } from "@foxing/core";
import type { BookClubCard } from "@foxing/types";
import { ButtonLink, Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { Finder, ForYouLists, foundFrom } from "~/components/clubs/finder";
import { HowBox } from "~/components/clubs/how";
import { PageShell } from "~/components/page-shell";
import { Container, EmptyState, FormError, PageHeader } from "~/components/ui";
import { clubPageHeaders } from "~/lib/loader.server";
import { openPage } from "~/lib/profile.server";
import { data } from "react-router";
import { buildMeta, noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/clubs";
import "~/styles/clubs.css";
import "~/styles/integrations.css";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, userId, url } = await openPage(context, request);
  const found = foundFrom(url);
  const [own, listed, forYou] = await Promise.all([
    userId ? views.ownBookClubs(db, userId) : { mine: [], closed: [] },
    views.listedBookClubs(db, found),
    userId ? views.clubsForYou(db, userId) : { shelf: [], friends: [] },
  ]);
  const mine = new Set(own.mine.map((c) => c.id));
  return data(
    {
      own,
      found,
      listed: listed.filter((c) => !mine.has(c.id)),
      forYou,
      signedIn: !!userId,
    },
    { headers: clubPageHeaders(!!userId) },
  );
}

export const headers: Route.HeadersFunction = ({ loaderHeaders }) => loaderHeaders;

export function meta({ location }: Route.MetaArgs) {
  // The list itself may be found by a search engine; a search of it is not a page of its own.
  return location.search
    ? noindexPageMeta("Book clubs | Foxing")
    : buildMeta({
        title: "Book clubs",
        description:
          "Book clubs on Foxing: find one by what it reads, see what it is reading now, and join.",
        pathname: "/clubs",
      });
}

/** What a club does, in the order it happens. */
const HOW = [
  "A club picks a book and reads it chapter by chapter",
  "You see the group's notes once you reach that chapter",
  "Members vote on the next book",
  "Meetings send reminders and show who is coming",
  "Clubs can be public or invite only",
];

/** How a club's vote on its next book came out; no club on Foxing cast these votes. */
const VOTE = [
  { title: "Jane Eyre", votes: 6 },
  { title: "Dracula", votes: 3 },
  { title: "Emma", votes: 2 },
];

/** What starting a club takes, in the order the site asks for it. */
const START = [
  { name: "Name your club", text: "Make it public or invite only." },
  { name: "Pick the first book", text: "Everyone reads at their own speed." },
  { name: "Invite your people", text: "Send them the link and they are in." },
];

/** A short list needs no search: the box and the genres show once there are more clubs than this. */
const FIND_FROM = 6;

/** The first rows of the first list, which are above the fold. */
const EAGER_ROWS = 6;

function ClubRow({ club, position }: { club: BookClubCard; position?: number }) {
  const [now] = club.reading;
  return (
    <Link to={`/clubs/${club.slug ?? club.id}`}>
      <div className="cap-card fx-club-row">
        {/* A club between books holds the same place, with its own name on it, so the rows line up. */}
        <CoverImage
          src={now?.book?.coverUrl ?? null}
          alt=""
          fallbackLabel={now?.book?.title ?? club.name}
          use="coverThumb"
          eager={position !== undefined && position < EAGER_ROWS}
          sizes="(min-width: 40rem) 112px, 88px"
        />
        <div className="cap-stack" data-gap="2">
          <h3 className="cap-title" data-size="5">
            {club.name}
          </h3>
          <p className="fx-prose-muted cap-clamp">
            {now?.book ? `Reading ${now.book.title} by ${now.book.author}` : "Between books"}
          </p>
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            Run by {personName(club.leader)} · {count(club.memberCount, "member")}
          </p>
        </div>
      </div>
    </Link>
  );
}

export default function Clubs({ loaderData }: Route.ComponentProps) {
  const { own, found, listed, forYou, signedIn } = loaderData;
  const { mine, closed } = useMyBookClubs(own, signedIn).data;
  const narrowed = !!found.q || !!found.genre;
  const restore = useRestoreBookClub();

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="8">
        <PageHeader
          title="Book clubs"
          actions={
            <div className="cap-cluster fx-clubs-top" data-gap="3">
              <ButtonLink to="/reads">Find a read</ButtonLink>
              <ButtonLink to="/clubs/new" variant="primary">
                Start a club
              </ButtonLink>
            </div>
          }
        />

        {signedIn ? (
          <section className="cap-stack" data-gap="5">
            <h2 className="fx-head" data-size="block">
              Your clubs
            </h2>
            {mine.length === 0 ? (
              <EmptyState title="You are not in a book club yet." />
            ) : (
              <div className="fx-clubs-grid">
                {mine.map((club, i) => (
                  <ClubRow key={club.id} club={club} position={i} />
                ))}
              </div>
            )}
          </section>
        ) : null}

        <ForYouLists forYou={forYou} what="Clubs" row={(club) => <ClubRow club={club} />} />

        {/* With no club listed there is nothing to search or to head: the page's own button starts the first one. */}
        {listed.length > 0 || narrowed ? (
          <section className="cap-stack" data-gap="5">
            {signedIn ? (
              <h2 className="fx-head" data-size="block">
                Open to join
              </h2>
            ) : null}
            {listed.length > FIND_FROM || narrowed ? (
              <Finder path="/clubs" label="Search book clubs" found={found} />
            ) : null}
            {listed.length === 0 ? (
              <p
                className="cap-text"
                data-size="small"
                data-tone="dim"
                data-face="ui"
                role="status"
              >
                No club matches. Try other words or another genre.
              </p>
            ) : (
              <div className="fx-clubs-grid">
                {listed.map((club, i) => (
                  <ClubRow key={club.id} club={club} position={signedIn ? undefined : i} />
                ))}
              </div>
            )}
          </section>
        ) : null}

        <HowBox
          title="How a club works"
          items={HOW}
          sample={
            <div className="cap-card cap-stack fx-clubs-vote" data-gap="4">
              <p className="fx-head" data-size="block">
                Next book: Jane Eyre
              </p>
              <ul className="cap-stack" data-gap="3">
                {VOTE.map((v) => (
                  <li key={v.title}>
                    <span className="cap-spread">
                      <strong>{v.title}</strong>
                      <span>{v.votes}</span>
                    </span>
                    <i />
                  </li>
                ))}
              </ul>
              <p>It won with 6 of 11 votes.</p>
            </div>
          }
        >
          <ButtonLink to="/features#together">See all club features</ButtonLink>
        </HowBox>

        <section className="cap-stack" data-gap="5">
          <h2 className="fx-head" data-size="block">
            Start your own
          </h2>
          <ol className="fx-integrations">
            {START.map((step, n) => (
              <li key={step.name} className="cap-stack fx-tab-group" data-gap="3" data-tint={n + 2}>
                <h3>{step.name}</h3>
                <p className="fx-guide-text-2">{step.text}</p>
              </li>
            ))}
          </ol>
          <p>
            <ButtonLink to="/clubs/new" variant="primary">
              Start a club
            </ButtonLink>
          </p>
        </section>

        {closed.length > 0 ? (
          <section className="cap-stack" data-gap="4">
            <h2 className="fx-head" data-size="block">
              Closed by you
            </h2>
            <ul className="cap-stack" data-gap="3">
              {closed.map((club) => (
                <li key={club.id} className="cap-cluster" data-gap="4" data-align="center">
                  <span className="cap-text" data-face="ui">
                    {club.name} · can come back until <Time at={club.restoreBy} format="date" />
                  </span>
                  <button
                    type="button"
                    className="cap-btn"
                    data-size="sm"
                    disabled={restore.pending}
                    onClick={() => restore.fire({ clubId: club.id })}
                  >
                    Bring it back
                  </button>
                </li>
              ))}
            </ul>
            <FormError error={restore.error} />
          </section>
        ) : null}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
