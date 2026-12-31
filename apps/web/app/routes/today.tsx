import { logEvent } from "@dustinedwards/site-runtime/log";
import { fromFollowed, useSavedTimezone, useToday } from "@foxing/client";
import { count, fromLeader, opensLine, timeOfDay } from "@foxing/client/read-words";
import { libraryRepo, views } from "@foxing/core";
import { useNow } from "capsomer/react/hooks";
import { Link } from "capsomer/react/link";
import { Meter } from "capsomer/react/meter";
import "capsomer/meter.css";
import { BookCard } from "~/components/book-card";
import { CoverImage } from "~/components/cover-image";
import { PageShell } from "~/components/page-shell";
import { FeedRows } from "~/components/social/feed-rows";
import { Button, Container } from "~/components/ui";
import type { ReadingStats, Streak, TodayRead } from "@foxing/types";
import { TonightCard, TonightHeading } from "~/components/tonight";
import { tonightFor } from "~/lib/tonight.server";
import { requireProfile } from "~/lib/profile.server";
import { suggestedBooks } from "~/lib/recommendations.server";
import type { Route } from "./+types/today";
import { noindexPageMeta } from "~/lib/seo";
import { bookHref, readPath } from "~/lib/book-href";
import "~/styles/stats.css";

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
  const { env, db, user, profile } = await requireProfile(context, request);
  const page = views.today(db, user.id, Date.now());
  // The two rows below the reader's own books are extras: one that fails leaves its row out, not the page down.
  const [today, alone, shelved, suggested, feed, stats, wanted] = await Promise.all([
    page,
    // One more than the reads they are in, so the newest that is in none of them is among these.
    page.then((t) => libraryRepo.listCurrentlyReading(db, user.id, user.id, t.reads.length + 1)),
    libraryRepo.libraryStatuses(db, user.id),
    suggestedBooks(env, user.id),
    views.feed(db, user.id, null).then(
      (feed) => feed.rows,
      (error: unknown) => {
        logEvent("today_row_failed", { row: "feed", error }, { level: "error" });
        return [];
      },
    ),
    views.stats(db, user.id, Date.now(), profile),
    libraryRepo.listLibrary(db, user.id, { status: "want", sort: "updated" }, 3, 0),
  ]);
  // A book being read inside a read shows in that read's card, so only one read alone shows here.
  const inReads = new Set(today.reads.map((r) => r.read.book.id));
  const known = new Set([
    ...inReads,
    ...today.waiting.map((w) => w.book?.id),
    ...Object.keys(shelved),
  ]);
  // A reader who has given no name is not greeted by their username.
  const firstName = profile.displayName?.trim().split(/\s+/)[0] || null;
  const tzHour = hourInZone(profile.timezone);
  const reading = alone.find((e) => !inReads.has(e.bookId)) ?? null;
  return {
    tonight: await tonightFor(db, env.MEDIA, user.id, reading, today.reads[0] ?? null),
    week: stats.week,
    wanted,
    firstName,
    greeting: timeOfDay(tzHour ?? new Date().getUTCHours()),
    timezone: tzHour === null ? null : profile.timezone,
    streak: stats.streak,
    // This year's books goal, the one a reader sets first, on the reader's own calendar.
    goal:
      stats.booksYearGoalTarget === null
        ? null
        : { year: stats.year, target: stats.booksYearGoalTarget, progress: stats.finishedThisYear },
    // Kept for hours, so checked against now: a book since shelved, or one they have a seat for, is not news to them.
    suggestions: suggested.filter((book) => !known.has(book.bookId)).slice(0, SUGGESTIONS),
    friends: fromFollowed(feed),
    today,
  };
}

export function meta() {
  return noindexPageMeta("Today | Foxing");
}

export default function Today({ loaderData }: Route.ComponentProps) {
  const { firstName, tonight, week, wanted, timezone, streak, goal, suggestions, friends } =
    loaderData;
  const { reads, waiting } = useToday(loaderData.today).data;
  useSavedTimezone(timezone);
  // With nothing open, the first suggestion is the book to start, and the rest follow below.
  const first = tonight ? undefined : suggestions[0];
  const more = first ? suggestions.slice(1) : suggestions;
  // Without a saved timezone the server greeting is a UTC guess, so correct it to the visitor's local hour once live.
  const now = useNow(60_000);
  const greeting =
    timezone || now === 0 ? loaderData.greeting : timeOfDay(new Date(now).getHours());
  const when = greeting === "evening" ? "Tonight" : "Today";

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        {tonight ? (
          <TonightHeading tonight={tonight} when={when} />
        ) : (
          <h1 className="fx-head" data-size="poster">
            {firstName ? `${firstName}, pick a book` : "Pick a book"}
          </h1>
        )}

        <div className="fx-home-grid">
          {tonight ? (
            <TonightCard tonight={tonight} live={now !== 0} />
          ) : (
            <section className="fx-block fx-tonight-empty">
              {first ? (
                <Link to={bookHref(first.slug)} className="fx-tonight-empty-art">
                  <CoverImage
                    src={first.coverUrl}
                    alt={`${first.title} by ${first.author}`}
                    fallbackLabel={first.title}
                    sizes="(min-width: 64rem) 220px, 40vw"
                    priority
                  />
                </Link>
              ) : null}
              <div className="cap-stack" data-gap="4">
                {first ? (
                  <div>
                    <h2 className="fx-book-title fx-tonight-empty-title">{first.title}</h2>
                    <p className="fx-label">{first.author}</p>
                  </div>
                ) : (
                  <h2 className="fx-head">Nothing open yet</h2>
                )}
                <p>Every classic is here to read, and your own ebooks open here too.</p>
                <div className="cap-cluster" data-gap="3">
                  {first ? <Button to={bookHref(first.slug)}>Open this book</Button> : null}
                  <Button to="/books" variant={first ? "secondary" : "primary"}>
                    Browse the books
                  </Button>
                </div>
              </div>
            </section>
          )}
          <div className="cap-stack" data-gap="4">
            {/* A reader who has not read yet is shown a book, not a week of zeros. */}
            {tonight || goal || week.some((d) => d.minutes > 0) ? (
              <Week week={week} streak={streak} goal={goal} />
            ) : null}
            {wanted.length > 0 ? (
              <section className="fx-block" aria-labelledby="today-shelf">
                <h2 className="fx-head" data-size="block" id="today-shelf">
                  Next on your shelf
                </h2>
                <div className="fx-shelf-row">
                  {wanted.map((book) => (
                    <Link key={book.bookId} to={bookHref(book.slug)}>
                      <CoverImage
                        src={book.coverUrl}
                        alt={`${book.title} by ${book.author}`}
                        fallbackLabel={book.title}
                        sizes="(min-width: 64rem) 150px, 30vw"
                      />
                    </Link>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        </div>

        {more.length > 0 ? (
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
              {more.map((book) => (
                <BookCard key={book.bookId} book={book} />
              ))}
            </div>
          </section>
        ) : null}

        {friends.length > 0 ? (
          <section className="cap-stack" data-gap="4" aria-labelledby="today-friends">
            <div className="cap-spread" data-gap="4" data-align="baseline">
              <h2 className="cap-title" data-size="3" id="today-friends">
                From people you follow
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

/** One read: the chapter that is the reader's to read now, what the leader has added to it, and how far along they are. */
function ReadCard({ today: t, live }: { today: TodayRead; live: boolean }) {
  const { read, chapter, continueWith } = t;
  const chapterPath = (chapterId: string) => `${readPath(read)}/chapters/${chapterId}`;
  const done = chapter !== null && chapter.finishedAt !== null;
  const leader = fromLeader(t);
  const opens = live ? opensLine(t) : null;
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
          <p className="cap-muted">
            <Link to={readPath(read)} className="hover-accent">
              {read.title}
            </Link>
          </p>
          <h3 className="fx-home-title-2" id={`read-${read.id}`}>
            {chapter ? chapter.title : read.book.title}
          </h3>
          {leader ? <p className="cap-muted">{leader}</p> : null}
          {continueWith ? (
            <p className="cap-muted">
              {count(t.behind, "earlier chapter")} to read.{" "}
              <Link to={chapterPath(continueWith.chapterId)}>
                Continue with {continueWith.title}
              </Link>
            </p>
          ) : null}
          {/* The reader's own clock, so only once the page is live in their browser. */}
          {opens ? <p className="cap-muted">{opens}</p> : null}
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
            <p className="cap-muted">{t.streak} chapters in a row</p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];

/** The last seven days of reading, the streak, and the year's goal. */
function Week({
  week,
  streak: s,
  goal,
}: {
  week: ReadingStats["week"];
  streak: Streak;
  goal: { year: number; target: number; progress: number } | null;
}) {
  const total = week.reduce((sum, d) => sum + d.minutes, 0);
  const days = week.filter((d) => d.minutes > 0).length;
  return (
    <aside className="fx-block">
      <h2 className="fx-head" data-size="block">
        {count(total, "minute")} this week
      </h2>
      <ol className="fx-week">
        {week.map((d, i) => (
          <li key={d.day} data-today={i === week.length - 1 || undefined}>
            <span
              className="fx-week-dot"
              data-read={d.minutes > 0 || undefined}
              aria-label={`${new Date(d.day).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })}: ${count(d.minutes, "minute")}`}
              role="img"
            >
              {d.minutes > 0 ? d.minutes : ""}
            </span>
            <span aria-hidden="true">{DAY_LETTERS[new Date(d.day).getUTCDay()]}</span>
          </li>
        ))}
      </ol>
      <p className="fx-label">
        You read on {days} of the last 7 days.
        {s.currentStreak > 1 ? ` ${s.currentStreak} days in a row.` : ""}
      </p>
      {goal ? (
        <Meter
          label={`${goal.year} goal`}
          value={Math.min(goal.progress, goal.target)}
          max={goal.target}
          display={`${goal.progress} of ${count(goal.target, "book")}`}
          valueText={`${goal.progress} of ${count(goal.target, "book")} read toward the ${goal.year} goal`}
        />
      ) : (
        <p className="cap-text" data-size="small">
          <Link to="/goals" className="link">
            Set a goal for the year
          </Link>
        </p>
      )}
    </aside>
  );
}

export const handle = { hydrate: true };
