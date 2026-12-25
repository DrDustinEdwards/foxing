// What Today opens on: the chapter to read tonight, or the talk for a reader who has read all that is open.
import { opensLine } from "@foxing/client/read-words";
import { plural } from "@drdustinedwards/site-helpers/text";
import { ButtonLink, Link } from "capsomer/react/link";
import { useState } from "react";
import { ChapterBars } from "~/components/chapter-bars";
import { CoverImage } from "~/components/cover-image";
import { bookHref, readPath } from "~/lib/book-href";
import { chapterPlace, minutesFrom, timeLeft } from "~/lib/tonight";
import type { TonightData } from "~/lib/tonight.server";

const placeIn = (t: TonightData) =>
  chapterPlace(t.chapters, new Set(t.finished), t.progressPct, t.nextId ?? undefined);

export function TonightHeading({ tonight, when }: { tonight: TonightData; when: string }) {
  const { index } = placeIn(tonight);
  return (
    <h1 className="fx-head" data-size="poster">
      {tonight.chapters.length > 0 && !tonight.caughtUp
        ? `${when}, chapter ${index + 1}.`
        : `${when}, ${tonight.book.title}.`}
    </h1>
  );
}

/**
 * Tonight's chapter: how long it is, how many to take, one button, and where it sits in the book. A reader who has finished
 * every open chapter of a read gets the talk and the day the next one opens instead.
 */
export function TonightCard({ tonight, live }: { tonight: TonightData; live: boolean }) {
  const { book, chapters, caughtUp, seat } = tonight;
  const { index, read } = placeIn(tonight);
  const [count, setCount] = useState(1);
  const lastOpen = tonight.lastOpenId
    ? chapters.findIndex((c) => c.id === tonight.lastOpenId)
    : chapters.length - 1;
  const left = caughtUp ? 0 : lastOpen + 1 - index;
  const minutes = caughtUp ? null : minutesFrom(chapters, index, count);
  // The finished chapters themselves; by count only for a place saved before chapters were marked.
  const done = new Set(
    tonight.finished.length > 0 ? tonight.finished : chapters.slice(0, read).map((c) => c.id),
  );
  const rest = minutesFrom(
    chapters.filter((c) => !done.has(c.id)),
    0,
  );
  const home = seat && readPath(seat.read);
  const href = home
    ? tonight.nextId
      ? `${home}/chapters/${tonight.nextId}`
      : home
    : `/read/${book.slug}`;
  // The reader's own clock, so only once the page is live in their browser.
  const opens = live && caughtUp && seat ? opensLine(seat) : null;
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
          {minutes === null ? null : <p className="fx-head fx-numeral">{minutes} min</p>}
        </div>
        {left > 1 ? (
          <div className="fx-choices" role="group" aria-label="How much to read">
            {[1, 2, 3].slice(0, left).map((n) => (
              <button
                key={n}
                type="button"
                className="cap-chip"
                aria-pressed={count === n}
                onClick={() => setCount(n)}
              >
                {plural(n, "chapter")}
              </button>
            ))}
          </div>
        ) : null}
        <ButtonLink to={href} variant="primary" className="fx-wide">
          {caughtUp
            ? tonight.nextId
              ? "Join the talk"
              : "See the read"
            : chapters.length > 0
              ? `Read chapter ${index + 1}`
              : "Keep reading"}
        </ButtonLink>
        {opens ? <p>{opens}</p> : null}
        {chapters.length > 0 ? (
          <div className="cap-stack" data-gap="3">
            <ChapterBars
              chapters={chapters}
              read={done}
              current={Array.from({ length: Math.min(count, left) }, (_, i) => index + i)}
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
