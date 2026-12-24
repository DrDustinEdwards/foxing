import { logEvent } from "@dustinedwards/site-runtime/log";
import { fromFollowed, useSavedTimezone, useToday } from "@foxing/client";
import {
  count,
  fromLeader,
  opensLine,
  personName,
  timeOfDay,
} from "@foxing/client/read-words";
import {
  catalogRepo,
  type Db,
  finishedChapterIds,
  libraryRepo,
  localYear,
  views,
} from "@foxing/core";
import { useNow } from "capsomer/react/hooks";
import { ButtonLink, Link } from "capsomer/react/link";
import { Meter } from "capsomer/react/meter";
import "capsomer/meter.css";
import { BookCard } from "~/components/book-card";
import { CoverImage } from "~/components/cover-image";
import { PageShell } from "~/components/page-shell";
import { FeedRows } from "~/components/social/feed-rows";
import { Button, Container } from "~/components/ui";
import type {
  GoalWithProgress,
  ProfileBook,
  ReadingStats,
  Streak,
  TodayRead,
} from "@foxing/types";
import { useState } from "react";
import { ChapterBars } from "~/components/chapter-bars";
import { cloudflareContext } from "~/context";
import { chapterPlace, minutesFrom, timeLeft } from "~/lib/tonight";
import { bodyBars } from "~/lib/tonight.server";
import { requireProfile } from "~/lib/profile.server";
import { suggestedBooks } from "~/lib/recommendations.server";
import type { Route } from "./+types/today";
import { noindexPageMeta } from "~/lib/seo";
import { bookHref } from "~/lib/book-href";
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
  const [today, alone, streak, goals, shelved, suggested, feed, stats, wanted] =
    await Promise.all([
      page,
      // One more than the reads they are in, so the newest that is in none of them is among these.
      page.then((t) =>
        libraryRepo.listCurrentlyReading(
          db,
          user.id,
          user.id,
          t.reads.length + 1,
        ),
      ),
      views.streak(db, user.id, Date.now(), profile),
      views.goals(db, user.id),
      libraryRepo.libraryStatuses(db, user.id),
      suggestedBooks(env, user.id),
      views.feed(db, user.id, null).then(
        (feed) => feed.rows,
        (error: unknown) => {
          logEvent(
            "today_row_failed",
            { row: "feed", error },
            { level: "error" },
          );
          return [];
        },
      ),
      views.stats(db, user.id),
      libraryRepo.listLibrary(
        db,
        user.id,
        { status: "want", sort: "updated" },
        3,
        0,
      ),
    ]);
  // A book being read inside a read shows in that read's card, so only one read alone shows here.
  const inReads = new Set(today.reads.map((r) => r.read.book.id));
  const known = new Set([
    ...inReads,
    ...today.waiting.map((w) => w.book?.id),
    ...Object.keys(shelved),
  ]);
  const firstName = personName(profile).split(/\s+/)[0];
  const tzHour = hourInZone(profile.timezone);
  // The year on the reader's own calendar, as their goal counts it.
  const year = localYear(Date.now(), profile.timezone);
  const reading = alone.find((e) => !inReads.has(e.bookId)) ?? null;
  return {
    tonight: await tonightFor(
      context,
      db,
      user.id,
      reading,
      today.reads[0] ?? null,
    ),
    week: stats.week,
    wanted,
    firstName,
    greeting: timeOfDay(tzHour ?? new Date().getUTCHours()),
    timezone: tzHour === null ? null : profile.timezone,
    streak,
    // This year's books goal, the one a reader sets first.
    goal:
      goals.find(
        (g) =>
          g.goal.type === "books" &&
          g.goal.periodType === "year" &&
          g.goal.year === year,
      ) ?? null,
    // Kept for hours, so checked against now: a book since shelved, or one they have a seat for, is not news to them.
    suggestions: suggested
      .filter((book) => !known.has(book.bookId))
      .slice(0, SUGGESTIONS),
    friends: fromFollowed(feed),
    today,
  };
}

/**
 * The book Today opens on: the one read alone, else the first read's. Its chapters give the bars and the minutes;
 * a book with no text to count shows its share read instead.
 */
async function tonightFor(
  context: Route.LoaderArgs["context"],
  db: Db,
  userId: string,
  reading: (ProfileBook & { progressPct: number }) | null,
  seat: TodayRead | null,
) {
  const inRead = reading ? null : seat;
  const id = reading?.bookId ?? inRead?.read.book.id;
  if (!id) return null;
  try {
    const book = await catalogRepo.getBookById(db, id, userId);
    if (!book) return null;
    const { env } = context.get(cloudflareContext);
    const [chapters, finished] = await Promise.all([
      bodyBars(db, env.MEDIA, userId, book),
      finishedChapterIds(db, userId, id),
    ]);
    const next = inRead ? (inRead.continueWith ?? inRead.chapter) : null;
    const read = new Set(finished);
    return {
      book: {
        slug: book.slug,
        title: book.title,
        author: book.author,
        coverUrl: book.coverUrl,
      },
      progressPct: reading?.progressPct ?? 0,
      chapters,
      finished: chapters.filter((c) => read.has(c.id)).map((c) => c.id),
      // In a read, the chapter is the read's own and opens on its page; alone, the reader opens where they were.
      nextId: next?.chapterId ?? null,
      readPath: inRead ? readPath(inRead.read) : null,
    };
  } catch (error) {
    logEvent("today_row_failed", { row: "tonight", error }, { level: "error" });
    return null;
  }
}

export function meta() {
  return noindexPageMeta("Today | Foxing");
}

export default function Today({ loaderData }: Route.ComponentProps) {
  const {
    firstName,
    tonight,
    week,
    wanted,
    timezone,
    streak,
    goal,
    suggestions,
    friends,
  } = loaderData;
  const { reads, waiting } = useToday(loaderData.today).data;
  useSavedTimezone(timezone);
  // Without a saved timezone the server greeting is a UTC guess, so correct it to the visitor's local hour once live.
  const now = useNow(60_000);
  const greeting =
    timezone || now === 0
      ? loaderData.greeting
      : timeOfDay(new Date(now).getHours());
  const when = greeting === "evening" ? "Tonight" : "Today";

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        {tonight ? (
          <Tonight tonight={tonight} when={when} />
        ) : (
          <>
            <h1 className="fx-head" data-size="poster">
              {firstName}, pick a book.
            </h1>
          </>
        )}

        <div className="fx-home-grid">
          {tonight ? (
            <TonightCard tonight={tonight} />
          ) : (
            <section className="fx-block fx-tonight-empty">
              <h2 className="fx-head">Nothing open yet.</h2>
              <p>
                Every classic is free to read, and your own ebooks open here
                too.
              </p>
              <div className="cap-cluster" data-gap="4">
                <Button to="/books">Browse the books</Button>
              </div>
            </section>
          )}
          <div className="cap-stack" data-gap="4">
            <Week week={week} streak={streak} goal={goal} />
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

        {suggestions.length > 0 ? (
          <section
            className="cap-stack"
            data-gap="4"
            aria-labelledby="today-suggested"
          >
            <div className="cap-spread" data-gap="4" data-align="baseline">
              <h2 className="cap-title" data-size="3" id="today-suggested">
                You might like
              </h2>
              <Link
                to="/find-next-book"
                className="cap-text"
                data-size="small"
                data-face="ui"
              >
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
          <section
            className="cap-stack"
            data-gap="4"
            aria-labelledby="today-friends"
          >
            <div className="cap-spread" data-gap="4" data-align="baseline">
              <h2 className="cap-title" data-size="3" id="today-friends">
                From people you follow
              </h2>
              <Link
                to="/feed"
                className="cap-text"
                data-size="small"
                data-face="ui"
              >
                All of it
              </Link>
            </div>
            <FeedRows rows={friends} />
          </section>
        ) : null}

        {reads.length > 0 || waiting.length > 0 ? (
          <section
            className="cap-stack"
            data-gap="5"
            aria-labelledby="today-reads"
          >
            <h2 className="cap-title" data-size="3" id="today-reads">
              Reading together
            </h2>
            {waiting.length > 0 ? (
              <ul
                className="cap-stack"
                data-gap="3"
                aria-label="Waiting on you"
              >
                {waiting.map((w) => (
                  <li
                    key={w.id}
                    className="cap-card cap-cluster fx-today-waiting"
                    data-gap="4"
                  >
                    <p className="cap-text cap-shrink" data-face="ui">
                      {w.seat.status === "invited"
                        ? `You are invited to ${w.title}.`
                        : `Your seat in ${w.title} is held until you pay.`}
                    </p>
                    <Button to={readPath(w)} variant="secondary">
                      {w.seat.status === "invited"
                        ? "See the read"
                        : "Finish paying"}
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

const readPath = (read: { id: string; slug: string | null }) =>
  `/reads/${read.slug ?? read.id}`;

/** One read: the chapter that is the reader's to read now, what the leader has added to it, and how far along they are. */
function ReadCard({ today: t, live }: { today: TodayRead; live: boolean }) {
  const { read, chapter, continueWith } = t;
  const chapterPath = (chapterId: string) =>
    `${readPath(read)}/chapters/${chapterId}`;
  const done = chapter !== null && chapter.finishedAt !== null;
  const leader = fromLeader(t);
  const opens = live ? opensLine(t) : null;
  return (
    <section
      className="cap-card fx-home-card-2"
      aria-labelledby={`read-${read.id}`}
    >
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
              {count(t.behind, "earlier chapter")} to read.{" "}
              <Link to={chapterPath(continueWith.chapterId)}>
                Continue with {continueWith.title}
              </Link>
            </p>
          ) : null}
          {/* The reader's own clock, so only once the page is live in their browser. */}
          {opens ? <p className="fx-home-text-2">{opens}</p> : null}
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
            <Button
              to={chapterPath(chapter.chapterId)}
              variant={done ? "secondary" : undefined}
            >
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

type TonightData = NonNullable<Route.ComponentProps["loaderData"]["tonight"]>;

const placeIn = (t: TonightData) =>
  chapterPlace(
    t.chapters,
    new Set(t.finished),
    t.progressPct,
    t.nextId ?? undefined,
  );

function Tonight({ tonight, when }: { tonight: TonightData; when: string }) {
  const { index } = placeIn(tonight);
  return (
    <h1 className="fx-head" data-size="poster">
      {tonight.chapters.length > 0
        ? `${when}, chapter ${index + 1}.`
        : `${when}, ${tonight.book.title}.`}
    </h1>
  );
}

/** Tonight's chapter: how long it is, how many to take, one button, and where it sits in the book. */
function TonightCard({ tonight }: { tonight: TonightData }) {
  const { book, chapters } = tonight;
  const { index, read } = placeIn(tonight);
  const [count, setCount] = useState(1);
  const left = chapters.length - index;
  const minutes = minutesFrom(chapters, index, count);
  const rest = minutesFrom(chapters, read);
  const href = tonight.readPath
    ? tonight.nextId
      ? `${tonight.readPath}/chapters/${tonight.nextId}`
      : tonight.readPath
    : `/read/${book.slug}`;
  return (
    <section className="fx-tonight" aria-labelledby="today-book">
      <Link to={bookHref(book.slug)} className="fx-tonight-art">
        <CoverImage
          src={book.coverUrl}
          alt={`${book.title} by ${book.author}`}
          fallbackLabel={book.title}
          sizes="(min-width: 64rem) 300px, 100vw"
          priority
        />
      </Link>
      <div className="cap-stack fx-tonight-body" data-gap="5">
        <div className="fx-tonight-title">
          <div>
            <h2 className="cap-title" data-size="4" id="today-book">
              <Link to={bookHref(book.slug)} className="hover-accent">
                {book.title}
              </Link>
            </h2>
            <p className="fx-label">{book.author}</p>
          </div>
          {minutes === null ? null : (
            <p className="fx-head fx-numeral">{minutes} min</p>
          )}
        </div>
        {left > 1 ? (
          <div
            className="fx-choices"
            role="group"
            aria-label="How much to read"
          >
            {[1, 2, 3].slice(0, left).map((n) => (
              <button
                key={n}
                type="button"
                className="cap-chip"
                aria-pressed={count === n}
                onClick={() => setCount(n)}
              >
                {n} {n === 1 ? "chapter" : "chapters"}
              </button>
            ))}
          </div>
        ) : null}
        <ButtonLink to={href} variant="primary" className="fx-wide">
          {chapters.length > 0 ? `Read chapter ${index + 1}` : "Keep reading"}
        </ButtonLink>
        {chapters.length > 0 ? (
          <div className="cap-stack" data-gap="3">
            <ChapterBars
              chapters={chapters}
              read={new Set(chapters.slice(0, read).map((c) => c.id))}
              current={Array.from(
                { length: Math.min(count, left) },
                (_, i) => index + i,
              )}
              label={`${read} of ${chapters.length} chapters read`}
            />
            <p className="fx-spread-words">
              <span>
                {read} of {chapters.length} chapters read
              </span>
              {rest === null ? null : <span>{timeLeft(rest)}</span>}
            </p>
          </div>
        ) : null}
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
  goal: GoalWithProgress | null;
}) {
  const total = week.reduce((sum, d) => sum + d.minutes, 0);
  const days = week.filter((d) => d.minutes > 0).length;
  return (
    <aside className="fx-block">
      <h2 className="fx-head" data-size="block">
        {total} {total === 1 ? "minute" : "minutes"} this week.
      </h2>
      <ol className="fx-week">
        {week.map((d, i) => (
          <li key={d.day} data-today={i === week.length - 1 || undefined}>
            <span
              className="fx-week-dot"
              data-read={d.minutes > 0 || undefined}
              aria-label={`${new Date(d.day).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })}: ${d.minutes} minutes`}
              role="img"
            >
              {d.minutes > 0 ? d.minutes : ""}
            </span>
            <span aria-hidden="true">
              {DAY_LETTERS[new Date(d.day).getUTCDay()]}
            </span>
          </li>
        ))}
      </ol>
      <p className="fx-label">
        You read on {days} of the last 7 days.
        {s.currentStreak > 1 ? ` ${s.currentStreak} days in a row.` : ""}
      </p>
      {goal ? (
        <Meter
          label={`${goal.goal.year} goal`}
          value={Math.min(goal.progress, goal.goal.target)}
          max={goal.goal.target}
          display={`${goal.progress} of ${goal.goal.target} ${goal.goal.target === 1 ? "book" : "books"}`}
          valueText={`${goal.progress} of ${goal.goal.target} books read toward the ${goal.goal.year} goal`}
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
