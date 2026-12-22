import { useToday, useUpdateMe } from "@foxing/client";
import { createDb, views } from "@foxing/core";
import { useNow } from "capsomer/react/hooks";
import { Link } from "capsomer/react/link";
import { Meter } from "capsomer/react/meter";
import "capsomer/meter.css";
import { CoverImage } from "~/components/cover-image";
import { PageShell } from "~/components/page-shell";
import { Button, Container, EmptyState } from "~/components/ui";
import { cloudflareContext } from "~/context";
import type { LibraryEntry as Entry, TodayRead } from "@foxing/types";
import { useEffect } from "react";
import { loadLibraryData } from "~/lib/library.server";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/today";
import { noindexPageMeta } from "~/lib/seo";

function timeOfDay(hour: number): string {
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

// The hour in the saved timezone, or null so the client falls back to the visitor's local hour (avoids a UTC greeting).
function hourInZone(tz: string | null): number | null {
  if (!tz) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "numeric",
      hour12: false,
    }).format(new Date());
    const n = Number.parseInt(parts, 10);
    return Number.isFinite(n) ? n % 24 : null;
  } catch {
    return null;
  }
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user, profile } = await requireProfile(env, request);
  const [data, today] = await Promise.all([
    loadLibraryData(env, user.id),
    views.today(createDb(env.DB), user.id, Date.now()),
  ]);
  // A book being read inside a read shows in that read's card, so only one read alone shows here.
  const inReads = new Set(today.reads.map((r) => r.read.book.id));
  const reading =
    data.library.find((e) => e.status === "reading" && !inReads.has(e.bookId)) ?? null;
  const firstName = (profile.displayName ?? profile.username).split(/\s+/)[0];
  const tzHour = hourInZone(profile.timezone);
  return {
    firstName,
    greeting: timeOfDay(tzHour ?? new Date().getUTCHours()),
    timezone: tzHour === null ? null : profile.timezone,
    reading,
    today,
  };
}

export function meta() {
  return noindexPageMeta("Today | Foxing");
}

/** Saves the browser's zone when the account has none or another, so the daily message and quiet hours run on the reader's clock. */
function useSavedTimezone(saved: string | null) {
  const { fire } = useUpdateMe();
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone && zone !== saved) fire({ timezone: zone });
    // Once a visit: `fire` is a new function each render.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [saved]);
}

export default function Today({ loaderData }: Route.ComponentProps) {
  const { firstName, reading, timezone } = loaderData;
  const { reads, waiting } = useToday(loaderData.today).data;
  useSavedTimezone(timezone);
  // Without a saved timezone the server greeting is a UTC guess, so correct it to the visitor's local hour once live.
  const now = useNow(60_000);
  const greeting =
    timezone || now === 0 ? loaderData.greeting : timeOfDay(new Date(now).getHours());

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <h1 className="fx-home-title">
          Good {greeting}, {firstName}.
        </h1>

        {waiting.length > 0 ? (
          <ul className="cap-stack" data-gap="3" aria-label="Waiting on you">
            {waiting.map((w) => (
              <li key={w.id} className="cap-card cap-cluster fx-today-waiting" data-gap="4">
                <p className="cap-text cap-shrink" data-face="ui">
                  {w.seat.status === "invited"
                    ? `You are invited to ${w.title}.`
                    : `Your seat in ${w.title} is held until you pay.`}
                </p>
                <Button to={readPath(w)} variant="secondary">
                  {w.seat.status === "invited" ? "See the read" : "Finish paying"}
                </Button>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="cap-stack" data-gap="6">
          {reads.map((r) => (
            <ReadCard key={r.read.id} today={r} live={now !== 0} />
          ))}
          {reads.length === 0 && !reading ? (
            <EmptyState title="You are not in a read yet.">
              <Button to="/clubs">Find a read</Button>
            </EmptyState>
          ) : null}
          {reading || reads.length === 0 ? <ContinueReadingCard reading={reading} /> : null}
        </div>
      </Container>
    </PageShell>
  );
}

const readPath = (read: { id: string; slug: string | null }) => `/reads/${read.slug ?? read.id}`;

/** In the reader's own zone, which the browser knows: "Wednesday at 6:00 AM". */
const formatOpens = (at: Date) =>
  `${at.toLocaleDateString(undefined, { weekday: "long" })} at ${at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;

/** One read: the chapter that is the reader's to read now, what the leader has added to it, and how far along they are. */
function ReadCard({ today: t, live }: { today: TodayRead; live: boolean }) {
  const { read, chapter, continueWith } = t;
  const chapterPath = (chapterId: string) => `${readPath(read)}/chapters/${chapterId}`;
  const done = chapter !== null && chapter.finishedAt !== null;
  const fromLeader = [
    t.hasIntro ? "an intro" : null,
    t.leaderNoteCount > 0
      ? `${t.leaderNoteCount} ${t.leaderNoteCount === 1 ? "note" : "notes"}`
      : null,
  ].filter(Boolean);
  return (
    <section className="cap-card fx-home-card-2" aria-labelledby={`read-${read.id}`}>
      <div className="fx-home-box">
        <Link to={readPath(read)}>
          <CoverImage
            src={read.book.coverUrl}
            alt={`${read.book.title} by ${read.book.author}`}
            fallbackLabel={read.book.title}
            sizes="132px"
          />
        </Link>
      </div>
      <div className="cap-stack" data-gap="5">
        <div className="cap-stack" data-gap="2">
          <p className="fx-home-text-2">
            <Link to={readPath(read)} className="hover-accent">
              {read.title}
            </Link>
          </p>
          <h2 className="fx-home-title-2" id={`read-${read.id}`}>
            {chapter ? chapter.title : read.book.title}
          </h2>
          {fromLeader.length > 0 ? (
            <p className="fx-home-text-2">From the leader: {fromLeader.join(" and ")}.</p>
          ) : null}
          {continueWith ? (
            <p className="fx-home-text-2">
              {t.behind} earlier {t.behind === 1 ? "chapter" : "chapters"} to read.{" "}
              <Link to={chapterPath(continueWith.chapterId)}>
                Continue with {continueWith.title}
              </Link>
            </p>
          ) : null}
          {/* The reader's own clock, so only once the page is live in their browser. */}
          {t.nextOpensAt !== null && live ? (
            <p className="fx-home-text-2">
              {chapter ? "The next chapter opens" : "The first chapter opens"}{" "}
              {formatOpens(new Date(t.nextOpensAt))}.
            </p>
          ) : null}
        </div>
        <Meter
          label="Chapters finished"
          value={t.chaptersFinished}
          max={Math.max(1, t.chapterCount)}
          display={`${t.chaptersFinished} of ${t.chapterCount} chapters`}
          valueText={`${t.chaptersFinished} of ${t.chapterCount} chapters of ${read.title} finished`}
        />
        <div className="cap-cluster" data-gap="4">
          {chapter ? (
            <Button to={chapterPath(chapter.chapterId)} variant={done ? "secondary" : undefined}>
              {done ? "Join the talk" : "Read today's chapter"}
            </Button>
          ) : null}
          {t.streak !== null && t.streak > 1 ? (
            <p className="fx-home-text-2">{t.streak} chapters in a row</p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function ContinueReadingCard({ reading }: { reading: Entry | null }) {
  if (!reading) {
    return (
      <section
        className="cap-text justify-center cap-card cap-stack fx-home-card"
        data-gap="6"
        data-align="center"
      >
        <p className="cap-title" data-size="4">
          Nothing in progress
        </p>
        <div>
          <Button to="/books">Browse the library</Button>
        </div>
      </section>
    );
  }

  const progress = Math.max(0, Math.min(100, Math.round(reading.progressPct)));
  return (
    <section className="cap-card fx-home-card-2">
      <div className="fx-home-box">
        <Link to={`/books/${reading.slug}`}>
          <CoverImage
            src={reading.coverUrl}
            alt={`${reading.title} by ${reading.author}`}
            fallbackLabel={reading.title}
            sizes="132px"
          />
        </Link>
      </div>
      <div className="cap-stack" data-gap="5">
        <div className="cap-stack" data-gap="2">
          <h2 className="fx-home-title-2">
            <Link to={`/books/${reading.slug}`} className="hover-accent">
              {reading.title}
            </Link>
          </h2>
          <p className="fx-home-text-2">{reading.author}</p>
        </div>
        <Meter
          label="Reading progress"
          value={progress}
          max={100}
          display={`${progress}% read`}
          valueText={`${progress}% of ${reading.title} read`}
        />
        <div>
          <Button to={`/books/${reading.slug}`} variant="secondary">
            Open book
          </Button>
        </div>
      </div>
    </section>
  );
}

export const handle = { hydrate: true };
