import { createDb, views } from "@foxing/core";
import { formatDate } from "capsomer/behavior/time";
import { ButtonLink, Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { Avatar, Chip, Container } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/me";
import { noindexPageMeta } from "~/lib/seo";

export function meta() {
  return noindexPageMeta("Your profile | Foxing");
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user, profile } = await requireProfile(env, request);
  const streak = await views.streak(createDb(env.DB), user.id);
  const joined = formatDate(profile.createdAt, { style: "monthYear" });
  return {
    profile: {
      username: profile.username,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
      bio: profile.bio,
      favoriteGenres: profile.favoriteGenres ?? [],
    },
    joined,
    stats: {
      booksFinished: streak.totalBooksFinished,
      dayStreak: streak.currentStreak,
      highlights: streak.totalHighlights,
    },
  };
}

// The whole reading record, one click from here.
const RECORD = [
  {
    title: "Reading record",
    links: [
      { to: "/diary", label: "Diary" },
      { to: "/stats", label: "Stats" },
      { to: "/goals", label: "Goals" },
      { to: "/year", label: "Year in reading" },
    ],
  },
  {
    title: "Collections",
    links: [
      { to: "/lists", label: "Lists" },
      { to: "/highlights", label: "Highlights" },
      { to: "/commonplace", label: "Commonplace" },
      { to: "/vocabulary", label: "Vocabulary" },
    ],
  },
];

function LinkRow({ label, links }: { label: string; links: { to: string; label: string }[] }) {
  return (
    <nav className="cap-cluster" data-gap="3" aria-label={label}>
      {links.map((l) => (
        <ButtonLink key={l.to} to={l.to} size="sm">
          {l.label}
        </ButtonLink>
      ))}
    </nav>
  );
}

export default function Me({ loaderData }: Route.ComponentProps) {
  const { profile, joined, stats } = loaderData;
  const name = profile.displayName ?? profile.username;
  const statTiles = [
    { label: "books finished", value: stats.booksFinished },
    { label: "day streak", value: stats.dayStreak },
    { label: "highlights", value: stats.highlights },
  ];

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <header className="items-start fx-me-stack">
          <Avatar src={profile.avatarUrl} name={name} size="lg" />
          <div className="cap-stack cap-shrink" data-gap="3">
            <div className="cap-stack" data-gap="2">
              <h1 className="fx-me-title">{name}</h1>
              <p className="fx-me-text">@{profile.username}</p>
            </div>
            {joined ? (
              <p className="cap-text" data-size="small" data-tone="muted" data-face="ui">
                Reading on Foxing since {joined}
              </p>
            ) : null}
          </div>
        </header>

        <LinkRow
          label="Your Foxing shortcuts"
          links={[
            { to: `/u/${profile.username}`, label: "Public profile" },
            { to: "/diary/new", label: "Log a book" },
          ]}
        />

        {profile.bio ? <p className="fx-me-text-2">{profile.bio}</p> : null}

        <section className="cap-card cap-stack fx-me-card" data-gap="6">
          <dl className="cap-text fx-me-grid" data-align="center">
            {statTiles.map((tile) => (
              <div key={tile.label} className="cap-stack fx-flip" data-gap="1">
                <dt className="fx-me-caps">{tile.label}</dt>
                <dd className="cap-title" data-size="3">
                  {tile.value}
                </dd>
              </div>
            ))}
          </dl>
          <div className="fx-me-box">
            <Link to="/library" className="cap-text link" data-size="small" data-face="ui">
              Go to your library
            </Link>
          </div>
        </section>

        {RECORD.map((group) => (
          <section key={group.title} className="cap-stack" data-gap="4">
            <h2 className="cap-title" data-size="3">
              {group.title}
            </h2>
            <LinkRow label={group.title} links={group.links} />
          </section>
        ))}

        {profile.favoriteGenres.length > 0 ? (
          <section className="cap-stack" data-gap="4">
            <h2 className="cap-title" data-size="3">
              Favorite genres
            </h2>
            <div className="cap-cluster" data-gap="3">
              {profile.favoriteGenres.map((g) => (
                <Chip key={g}>{g}</Chip>
              ))}
            </div>
          </section>
        ) : null}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
