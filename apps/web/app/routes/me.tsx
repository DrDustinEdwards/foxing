import { catalogRepo, views } from "@foxing/core";
import { PLUS_PRICING } from "@foxing/core/billing/config";
import { plural } from "@drdustinedwards/site-helpers/text";
import { money, personName } from "@foxing/client/read-words";
import { formatDate } from "capsomer/behavior/time";
import { ButtonLink, Link } from "capsomer/react/link";
import { Meter } from "capsomer/react/meter";
import "capsomer/meter.css";
import { PageShell } from "~/components/page-shell";
import { Avatar, Chip, Container } from "~/components/ui";
import { requireProfile } from "~/lib/profile.server";
import {
  COLLECTION_LINKS,
  READING_LINKS,
  VOCABULARY_LINK,
} from "~/lib/record-links";
import type { Route } from "./+types/me";
import "~/styles/stats.css";
import { noindexPageMeta } from "~/lib/seo";

export function meta() {
  return noindexPageMeta("Your profile | Foxing");
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, user, profile } = await requireProfile(context, request);
  const stats = await views.stats(db, user.id);
  return {
    profile: {
      username: profile.username,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
      bio: profile.bio,
      favoriteGenres: (profile.favoriteGenres ?? []).map(
        catalogRepo.genreLabel,
      ),
    },
    joined: formatDate(profile.createdAt, { style: "monthYear" }),
    year: stats.year,
    finished: stats.finishedThisYear,
    target: stats.booksYearGoalTarget,
    streak: stats.streak.currentStreak,
    highlights: stats.streak.totalHighlights,
    plus: profile.subscriptionTier === "plus",
  };
}

// The whole reading record and the people in it, one tap from here.
const ROWS = [
  {
    title: "Your reading",
    links: [...READING_LINKS, ...COLLECTION_LINKS.slice(0, 2)],
  },
  {
    title: "What you kept",
    links: [...COLLECTION_LINKS.slice(2), VOCABULARY_LINK],
  },
  {
    title: "People",
    links: [
      { to: "/messages", label: "Messages" },
      { to: "/notifications", label: "Notifications" },
      { to: "/feed", label: "Friends and following" },
    ],
  },
];

export default function Me({ loaderData }: Route.ComponentProps) {
  const { profile, joined, year, finished, target, streak, highlights, plus } =
    loaderData;
  const name = personName(profile);
  const tiles = [
    { label: "books this year", value: finished },
    { label: "day streak", value: streak },
    { label: "highlights", value: highlights },
  ];

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <header className="fx-me-head">
          <Avatar src={profile.avatarUrl} name={name} size="lg" />
          <div className="cap-stack cap-shrink" data-gap="2">
            <h1 className="fx-head">{name}</h1>
            <p className="fx-small-dim">
              @{profile.username}
              {joined ? `. Reading since ${joined}.` : ""}
            </p>
          </div>
          <Link to="/settings" className="fx-me-settings">
            Settings
          </Link>
        </header>

        {profile.bio ? <p>{profile.bio}</p> : null}

        <div className="cap-cluster" data-gap="3">
          <ButtonLink to={`/u/${profile.username}`}>
            Your profile page
          </ButtonLink>
          <ButtonLink to="/diary/new">Log a book</ButtonLink>
        </div>

        <dl className="fx-me-tiles">
          {tiles.map((tile) => (
            <div
              key={tile.label}
              className="fx-block cap-stack fx-flip"
              data-gap="1"
            >
              <dt className="fx-small-dim">{tile.label}</dt>
              <dd className="fx-numeral">{tile.value}</dd>
            </div>
          ))}
        </dl>

        {target ? (
          <section className="fx-block cap-stack" data-gap="3">
            <div className="cap-spread" data-gap="4" data-align="baseline">
              <h2 className="fx-head" data-size="block">
                Goal: {plural(target, "book")}
              </h2>
            </div>
            <Meter
              label={`Books finished in ${year}`}
              value={Math.min(finished, target)}
              max={target}
              display={`${finished} of ${plural(target, "book")}`}
              valueText={`${finished} of ${plural(target, "book")} finished in ${year}`}
            />
          </section>
        ) : null}

        {ROWS.map((group) => (
          <section key={group.title} className="cap-stack" data-gap="4">
            <h2 className="fx-head" data-size="block">
              {group.title}
            </h2>
            <nav className="fx-rows" aria-label={group.title}>
              {group.links.map((l) => (
                <Link key={l.to} to={l.to} className="fx-row">
                  <span className="fx-row-main">
                    <strong>{l.label}</strong>
                  </span>
                </Link>
              ))}
            </nav>
          </section>
        ))}

        {profile.favoriteGenres.length > 0 ? (
          <section className="cap-stack" data-gap="4">
            <h2 className="fx-head" data-size="block">
              Favorite genres
            </h2>
            <div className="cap-cluster" data-gap="3">
              {profile.favoriteGenres.map((g) => (
                <Chip key={g}>{g}</Chip>
              ))}
            </div>
          </section>
        ) : null}

        {plus ? null : (
          <div className="fx-block fx-me-plus" data-tone="quiet">
            <p>
              <strong>Foxing Plus</strong>
              <br />
              {money(PLUS_PRICING.monthlyCents, "usd")} a month. AI helps you
              through a book.
            </p>
            <ButtonLink to="/features">See Plus</ButtonLink>
          </div>
        )}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
