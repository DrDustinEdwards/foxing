import { useToday, useUpdateMe } from "@foxing/client";
import { fromLeader } from "@foxing/client/read-words";
import { createDb, views } from "@foxing/core";
import { useNow } from "capsomer/react/hooks";
import { Link } from "capsomer/react/link";
import { Meter } from "capsomer/react/meter";
import "capsomer/meter.css";
import { BookCard } from "~/components/book-card";
import { CoverImage } from "~/components/cover-image";
import { PageShell } from "~/components/page-shell";
import { FeedRows } from "~/components/social/feed-rows";
import { Button, Container } from "~/components/ui";
import { cloudflareContext } from "~/context";
import type { GoalWithProgress, LibraryEntry as Entry, Streak, TodayRead } from "@foxing/types";
import { useEffect } from "react";
import { loadLibraryData } from "~/lib/library.server";
import { requireProfile } from "~/lib/profile.server";
import { suggestedBooks } from "~/lib/recommendations.server";
import type { Route } from "./+types/today";
import { noindexPageMeta } from "~/lib/seo";
import { bookHref } from "~/lib/book-href";
import "~/styles/stats.css";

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

/** One row of covers at the page's widest. */
const SUGGESTIONS = 5;

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user, profile } = await requireProfile(env, request);
  const db = createDb(env.DB);
  // The two rows below the reader's own books are extras: one that fails leaves its row out, not the page down.
  const [data, today, suggested, feed] = await Promise.all([
    loadLibraryData(env, user.id),
    views.today(db, user.id, Date.now()),
    suggestedBooks(env, user.id),
    views
      .feed(db, user.id, null)
      .then((page) => page.rows)
      .catch(() => []),
  ]);
  // A book being read inside a read shows in that read's card, so only one read alone shows here.
  const inReads = new Set(today.reads.map((r) => r.read.book.id));
  const seated = new Set([...inReads, ...today.waiting.map((w) => w.book?.id)]);
  const shelved = new Set(data.library.map((e) => e.bookId));
  const reading =
    data.library.find((e) => e.status === "reading" && !inReads.has(e.bookId)) ?? null;
  const firstName = (profile.displayName ?? profile.username).split(/\s+/)[0];
  const tzHour = hourInZone(profile.timezone);
  // The year on the reader's own calendar, as their goal counts it.
  const year = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tzHour === null ? "UTC" : (profile.timezone ?? "UTC"),
      year: "numeric",
    }).format(new Date()),
  );
  return {
    firstName,
    greeting: timeOfDay(tzHour ?? new Date().getUTCHours()),
    timezone: tzHour === null ? null : profile.timezone,
    reading,
    streak: data.streak,
    // This year's books goal, the one a reader sets first.
    goal:
      data.goals.find(
        (g) => g.goal.type === "books" && g.goal.periodType === "year" && g.goal.year === year,
      ) ?? null,
    // Kept for hours, so checked against now: a book since shelved, or one they have a seat for, is not news to them.
    suggestions: suggested
      .filter((book) => !seated.has(book.bookId) && !shelved.has(book.bookId))
      .slice(0, SUGGESTIONS),
    friends: feed.filter((r) => r.kind === "activity").slice(0, 3),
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
  const { firstName, reading, timezone, streak, goal, suggestions, friends } = loaderData;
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

        <div className="fx-home-grid">
          {/* Reading only inside a read: that read's card below is where they continue. */}
          {reading || reads.length === 0 ? <ContinueReadingCard reading={reading} /> : null}
          <StreakCard streak={streak} goal={goal} />
        </div>

        {suggestions.length > 0 ? (
          <section className="cap-stack" data-gap="4" aria-labelledby="today-suggested">
            <div className="cap-spread" data-gap="4" data-align="baseline">
              <h2 className="cap-title" data-size="3" id="today-suggested">
                You might like
              </h2>
              <Link to="/find-next-book" className="cap-text" data-size="small" data-face="ui">
                More
              </Link>
            </div>
            <div className="fx-grid-2 fx-find-next-book-grid">
              {suggestions.map((book) => (
                <BookCard key={book.bookId} book={book} />
              ))}
            </div>
          </section>
        ) : null}

        {friends.length > 0 ? (
          <section className="cap-stack" data-gap="4" aria-labelledby="today-friends">
            <div className="cap-spread" data-gap="4" data-align="baseline">
              <h2 className="cap-title" data-size="3" id="today-friends">
                From your friends
              </h2>
              <Link to="/feed" className="cap-text" data-size="small" data-face="ui">
                All of it
              </Link>
            </div>
            <FeedRows rows={friends} />
          </section>
        ) : null}

        {reads.length > 0 || waiting.length > 0 ? (
          <section className="cap-stack" data-gap="5" aria-labelledby="today-reads">
            <h2 className="cap-title" data-size="3" id="today-reads">
              Reading together
            </h2>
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
            {reads.map((r) => (
              <ReadCard key={r.read.id} today={r} live={now !== 0} />
            ))}
          </section>
        ) : null}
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
  const leader = fromLeader(t);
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
          <h3 className="fx-home-title-2" id={`read-${read.id}`}>
            {chapter ? chapter.title : read.book.title}
          </h3>
          {leader ? <p className="fx-home-text-2">{leader}</p> : null}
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
        <h2 className="cap-title" data-size="4">
          Pick a book to read
        </h2>
        <div>
          <Button to="/books">Browse the books</Button>
        </div>
      </section>
    );
  }

  const progress = Math.max(0, Math.min(100, Math.round(reading.progressPct)));
  return (
    <section className="cap-card fx-home-card-2">
      <div className="fx-home-box">
        <Link to={bookHref(reading.slug)}>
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
            <Link to={bookHref(reading.slug)} className="hover-accent">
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
          <Button to={bookHref(reading.slug)} variant="secondary">
            Open book
          </Button>
        </div>
      </div>
    </section>
  );
}

function StreakCard({ streak: s, goal }: { streak: Streak; goal: GoalWithProgress | null }) {
  return (
    <aside className="cap-card cap-stack fx-home-card-3" data-gap="6">
      <div className="cap-stack" data-gap="5">
        <h2 className="cap-title" data-size="3">
          Reading streak
        </h2>
        <p className="fx-home-title-3">
          {s.currentStreak}
          <span className="fx-home-label">{s.currentStreak === 1 ? "day" : "days"}</span>
        </p>
      </div>
      <dl className="cap-text fx-ruled fx-home-grid-2" data-align="center">
        <div className="cap-stack fx-flip" data-gap="1">
          <dt className="fx-caps fx-goals-caps">longest</dt>
          <dd className="cap-title" data-size="4">
            {s.longestStreak}
          </dd>
        </div>
        <div className="cap-stack fx-flip" data-gap="1">
          <dt className="fx-caps fx-goals-caps">finished</dt>
          <dd className="cap-title" data-size="4">
            {s.totalBooksFinished}
          </dd>
        </div>
      </dl>
      {goal ? (
        <Meter
          label={`${goal.goal.year} goal`}
          value={Math.min(goal.progress, goal.goal.target)}
          max={goal.goal.target}
          display={`${goal.progress} of ${goal.goal.target} ${goal.goal.target === 1 ? "book" : "books"}`}
          valueText={`${goal.progress} of ${goal.goal.target} books read toward the ${goal.goal.year} goal`}
        />
      ) : (
        <p className="cap-text" data-size="small" data-face="ui">
          <Link to="/goals">Set a goal for the year</Link>
        </p>
      )}
    </aside>
  );
}

export const handle = { hydrate: true };
