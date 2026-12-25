// A book club's shelf: the books it wants to read with each one's pitch, books that fit its members, its goal, its record, and what
// is coming up. Members only.
import {
  useAddWanted,
  useClubShelf,
  useWantList,
  type WantListProps,
} from "@foxing/client/book-clubs";
import { personName } from "@foxing/client/read-words";
import { pollFromWanted } from "@foxing/client/talk-forms";
import { bestWords, COMING_UP, goalWords, recordWords } from "@foxing/client/talk-words";
import { Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { lazy, Suspense, useState } from "react";
import type { SuggestedBook } from "../book-combobox";
import { FormError } from "../ui";
import { bookHref } from "~/lib/book-href";

const BookCombobox = lazy(() =>
  import("../book-combobox").then((m) => ({ default: m.BookCombobox })),
);

const Heading = ({ children }: { children: React.ReactNode }) => (
  <h2 className="cap-title" data-size="3">
    {children}
  </h2>
);
const Dim = ({ children }: { children: React.ReactNode }) => (
  <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
    {children}
  </p>
);

function AddWanted({ clubId }: { clubId: string }) {
  const add = useAddWanted();
  const [book, setBook] = useState<SuggestedBook | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!book) return;
    const pitch = String(new FormData(e.currentTarget).get("pitch") ?? "").trim();
    if (await add.run({ clubId, bookId: book.id, ...(pitch && { pitch }) })) setBook(null);
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="3" data-align="start">
      <Suspense fallback={null}>
        <BookCombobox label="Suggest a book" onPick={setBook} />
      </Suspense>
      {book ? (
        <>
          <label className="cap-stack" data-gap="2">
            <span className="group-label">Why {book.title}?</span>
            <input name="pitch" maxLength={500} className="cap-input py-2 fx-full" />
          </label>
          <button type="submit" className="cap-btn" data-size="sm" disabled={add.pending}>
            {add.pending ? "Adding..." : "Add to the list"}
          </button>
        </>
      ) : null}
      <FormError error={add.error} />
    </form>
  );
}

/** The left column: the want list, with its poll button, and the books that fit the club. */
export function ClubWantList({ clubId, canWrite, canPoll }: WantListProps) {
  const { list, add, remove, poll } = useWantList(clubId);
  const shelf = list.data;
  if (!shelf)
    return (
      <FormError
        error={list.isError ? "The club's want list did not load. Reload the page." : null}
      />
    );
  const { want, suggestions } = shelf;

  return (
    <section className="cap-stack" data-gap="4">
      <Heading>Books we want to read</Heading>
      {want.length === 0 ? (
        <Dim>Nothing yet. Suggest the first one.</Dim>
      ) : (
        <ul className="cap-stack" data-gap="3">
          {want.map((w) => (
            <li key={w.book.id} className="cap-stack" data-gap="1">
              <span className="cap-text" data-face="ui">
                <Link to={bookHref(w.book.slug)}>{w.book.title}</Link> by {w.book.author}
              </span>
              {w.pitch ? <span className="cap-text">{w.pitch}</span> : null}
              <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                Suggested by {personName(w.addedBy)}
                {w.canRemove ? (
                  <>
                    {" · "}
                    <button
                      type="button"
                      className="fx-ui-accent"
                      disabled={remove.pending}
                      aria-label={`Take off: ${w.book.title}`}
                      onClick={() => remove.fire({ clubId, bookId: w.book.id })}
                    >
                      Take off
                    </button>
                  </>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {want.length >= 2 && canPoll ? (
        <button
          type="button"
          className="cap-btn"
          data-size="sm"
          disabled={poll.pending}
          onClick={() => poll.fire({ readId: clubId, ...pollFromWanted(want) })}
        >
          {poll.pending ? "Making the poll..." : "Make a poll from these"}
        </button>
      ) : null}
      <FormError error={poll.error ?? remove.error} />
      {canWrite ? <AddWanted clubId={clubId} /> : null}
      {suggestions.length > 0 ? (
        <div className="cap-stack" data-gap="3">
          <h3 className="cap-title" data-size="4">
            Books that fit this club
          </h3>
          <ul className="cap-stack" data-gap="3">
            {suggestions.map((s) => (
              <li key={s.book.id} className="cap-stack" data-gap="1">
                <span className="cap-text" data-face="ui">
                  <Link to={bookHref(s.book.slug)}>{s.book.title}</Link> by {s.book.author}
                </span>
                <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                  {s.reason}
                  {canWrite ? (
                    <>
                      {" · "}
                      <button
                        type="button"
                        className="fx-ui-accent"
                        disabled={add.pending}
                        aria-label={`Add to the list: ${s.book.title}`}
                        onClick={() => add.fire({ clubId, bookId: s.book.id })}
                      >
                        Add to the list
                      </button>
                    </>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
          <FormError error={add.error} />
        </div>
      ) : null}
    </section>
  );
}

/** The side column: the goal for the year, what is coming up, and the club's record. */
export function ClubRecord({ clubId }: { clubId: string }) {
  const { data: shelf, isError } = useClubShelf(clubId);
  if (!shelf)
    return (
      <FormError
        error={isError ? "The club's goal and record did not load. Reload the page." : null}
      />
    );
  const { goal, comingUp, record } = shelf;

  return (
    <>
      {goal ? (
        <section className="cap-stack" data-gap="3">
          <Heading>Our goal</Heading>
          <p id="club-goal" className="cap-text" data-face="ui">
            {goalWords(goal)}
          </p>
          <progress
            aria-labelledby="club-goal"
            max={goal.books}
            value={Math.min(goal.finished, goal.books)}
          />
        </section>
      ) : null}
      {comingUp.length > 0 ? (
        <section className="cap-stack" data-gap="3">
          <Heading>Coming up</Heading>
          <ul className="cap-stack" data-gap="2">
            {comingUp.map((e) => (
              <li
                key={`${e.kind}${e.at}${e.title}`}
                className="cap-text"
                data-size="small"
                data-face="ui"
              >
                <Time at={e.at} format="date" /> · {COMING_UP[e.kind]}:{" "}
                {e.readSlug ? <Link to={`/reads/${e.readSlug}`}>{e.title}</Link> : e.title}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {record.books.length > 0 ? (
        <section className="cap-stack" data-gap="3">
          <Heading>Club record</Heading>
          <p className="cap-text" data-size="small" data-face="ui">
            {recordWords(record)}
          </p>
          {record.best.length > 0 ? (
            <>
              <h3 className="group-label">Rated best</h3>
              <ol className="cap-stack" data-gap="2">
                {record.best.map((b) => (
                  <li key={b.read.id} className="cap-text" data-size="small" data-face="ui">
                    <Link to={`/reads/${b.read.slug ?? b.read.id}`}>{b.book.title}</Link> ·{" "}
                    {bestWords(b)}
                  </li>
                ))}
              </ol>
            </>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
