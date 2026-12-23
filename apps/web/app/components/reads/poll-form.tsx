// The one poll form: what the choices are (books, dates, yes or no, anything), how people vote (one choice, ranked, several) and
// when it closes. Loaded when "New poll" is pressed.
import { useCreatePoll } from "@foxing/client";
import {
  MAX_POLL_OPTIONS,
  POLL_HELP,
  POLL_KINDS,
  POLL_VOTING,
  pollInputFrom,
  type PollKind,
  type PollVoting,
} from "@foxing/client/talk-forms";
import { formatDate } from "capsomer/behavior/time";
import { useId, useState } from "react";
import { FormError } from "~/components/ui";
import { fromDateField, typedIn } from "~/lib/read-form";
import { BookCombobox, type SuggestedBook } from "../book-combobox";
import "~/styles/clubs.css";

export default function PollForm({
  readId,
  club,
  onDone,
}: {
  readId: string;
  /** In a book club the winning book starts the club's next read. */
  club: boolean;
  onDone: () => void;
}) {
  const createPoll = useCreatePoll();
  const id = useId();
  const [kind, setKind] = useState<PollKind>(club ? "books" : "text");
  const [voting, setVoting] = useState<PollVoting>("single");
  const [books, setBooks] = useState<SuggestedBook[]>([]);
  const [count, setCount] = useState(2);
  const [problem, setProblem] = useState<string | null>(null);

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = typedIn(new FormData(e.currentTarget));
    const names = Array.from({ length: count }, (_, i) => `opt${i}`);
    const input = pollInputFrom(
      {
        title: text("title"),
        kind,
        voting,
        books,
        texts: names.map(text),
        dates: names.map((name) => fromDateField(text(name))),
        most: Number(text("max")),
        closesAt: fromDateField(text("closes")),
      },
      (when) => formatDate(when, { style: "long", time: true }) ?? "",
    );
    if (typeof input === "string") return setProblem(input);
    setProblem(null);
    const made = await createPoll.run({ readId, ...input });
    if (made) onDone();
  }

  return (
    <form onSubmit={(e) => void create(e)} className="cap-card cap-stack" data-gap="4">
      <div className="cap-field">
        <label htmlFor={`${id}-title`}>Poll question</label>
        <input id={`${id}-title`} name="title" required maxLength={240} className="cap-input" />
      </div>
      <div className="cap-field">
        <label htmlFor={`${id}-kind`}>What are the choices?</label>
        <select
          id={`${id}-kind`}
          className="cap-input"
          value={kind}
          onChange={(e) => setKind(e.target.value as PollKind)}
        >
          {POLL_KINDS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>

      {kind === "books" ? (
        <div className="cap-stack" data-gap="3">
          {books.length > 0 ? (
            <ul className="cap-stack" data-gap="2">
              {books.map((b) => (
                <li key={b.id} className="cap-spread" data-gap="3" data-align="center">
                  <span className="cap-text" data-face="ui">
                    {b.title} · {b.author}
                  </span>
                  <button
                    type="button"
                    className="fx-ui-small fx-club-schedule-btn-2"
                    aria-label={`Remove ${b.title}`}
                    onClick={() => setBooks((list) => list.filter((x) => x.id !== b.id))}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {books.length < MAX_POLL_OPTIONS ? (
            <BookCombobox
              label={books.length === 0 ? "Add a book" : "Add another book"}
              help={club ? POLL_HELP.books : undefined}
              onPick={(b) =>
                setBooks((list) => (list.some((x) => x.id === b.id) ? list : [...list, b]))
              }
            />
          ) : null}
        </div>
      ) : kind === "yesno" ? null : (
        <div className="cap-stack" data-gap="3">
          {Array.from({ length: count }, (_, i) => (
            <input
              // An index key: choices are only appended, and the field name opt{i} is positional too.
              key={`${kind}-${i}`}
              name={`opt${i}`}
              type={kind === "dates" ? "datetime-local" : "text"}
              required={i < 2}
              maxLength={240}
              aria-label={kind === "dates" ? `Date ${i + 1}` : `Option ${i + 1}`}
              placeholder={kind === "dates" ? undefined : `Option ${i + 1}`}
              className="cap-input"
            />
          ))}
          {count < MAX_POLL_OPTIONS ? (
            <div>
              <button
                type="button"
                onClick={() => setCount((n) => n + 1)}
                className="fx-ui-small fx-club-schedule-btn-2"
              >
                {kind === "dates" ? "Add date" : "Add option"}
              </button>
            </div>
          ) : null}
        </div>
      )}

      {kind === "yesno" ? null : (
        <div className="cap-field">
          <label htmlFor={`${id}-voting`}>How do people vote?</label>
          <select
            id={`${id}-voting`}
            className="cap-input"
            value={voting}
            onChange={(e) => setVoting(e.target.value as PollVoting)}
          >
            {POLL_VOTING.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {voting === "irv" ? (
            <p className="cap-text" data-size="small" data-tone="muted">
              {POLL_HELP.ranked}
            </p>
          ) : null}
        </div>
      )}
      {kind !== "yesno" && voting === "several" ? (
        <div className="cap-field">
          <label htmlFor={`${id}-max`}>How many can each person pick?</label>
          <input
            id={`${id}-max`}
            name="max"
            type="number"
            min={2}
            max={Math.max(2, kind === "books" ? books.length : count)}
            defaultValue={2}
            required
            className="cap-input"
          />
        </div>
      ) : null}
      <div className="cap-field">
        <label htmlFor={`${id}-closes`}>Closes (optional)</label>
        <input id={`${id}-closes`} name="closes" type="datetime-local" className="cap-input" />
        <p className="cap-text" data-size="small" data-tone="muted">
          {POLL_HELP.closes}
        </p>
      </div>
      <div>
        <button
          type="submit"
          disabled={createPoll.pending}
          className="cap-btn"
          data-variant="primary"
          data-size="sm"
        >
          Create poll
        </button>
      </div>
      <FormError error={problem ?? createPoll.error} />
    </form>
  );
}
