// The one poll form: what the choices are (books, dates, yes or no, anything), how people vote (one choice, ranked, several) and
// when it closes. Loaded when "New poll" is pressed.
import { useCreatePoll } from "@foxing/client";
import type { CreatePollInput } from "@foxing/types";
import { formatDate } from "capsomer/behavior/time";
import { useId, useState } from "react";
import { FormError } from "~/components/ui";
import { BookCombobox, type SuggestedBook } from "../book-combobox";

type Kind = "text" | "books" | "dates" | "yesno";
type Voting = "single" | "irv" | "several";
const MAX_OPTIONS = 12;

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
  const [kind, setKind] = useState<Kind>(club ? "books" : "text");
  const [voting, setVoting] = useState<Voting>("single");
  const [books, setBooks] = useState<SuggestedBook[]>([]);
  const [count, setCount] = useState(2);
  const [problem, setProblem] = useState<string | null>(null);

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const typed = Array.from({ length: count }, (_, i) => String(form.get(`opt${i}`) ?? "").trim());
    let options: CreatePollInput["options"];
    if (kind === "books") options = books.map((b) => ({ id: b.id, label: b.title, bookId: b.id }));
    else if (kind === "yesno")
      options = [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ];
    else if (kind === "dates")
      options = typed.flatMap((value, i) => {
        const startsAt = new Date(value).getTime();
        return Number.isFinite(startsAt)
          ? [
              {
                id: `o${i}`,
                label: formatDate(startsAt, { style: "long", time: true }) ?? value,
                startsAt,
              },
            ]
          : [];
      });
    else options = typed.flatMap((label, i) => (label ? [{ id: `o${i}`, label }] : []));
    if (options.length < 2) return setProblem("Give at least two choices.");
    const closes = new Date(String(form.get("closes") ?? "")).getTime();
    const several = kind !== "yesno" && voting === "several";
    setProblem(null);
    const made = await createPoll.run({
      readId,
      title: String(form.get("title") ?? "").trim(),
      pollType: kind !== "yesno" && voting === "irv" ? "irv" : "single",
      ...(several ? { maxChoices: Number(form.get("max")) || 2 } : {}),
      options,
      ...(Number.isFinite(closes) ? { closesAt: closes } : {}),
    });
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
          onChange={(e) => setKind(e.target.value as Kind)}
        >
          <option value="books">Books</option>
          <option value="dates">Dates for a meeting</option>
          <option value="yesno">Yes or no</option>
          <option value="text">Anything else</option>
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
                    className="fx-club-schedule-btn-2"
                    aria-label={`Remove ${b.title}`}
                    onClick={() => setBooks((list) => list.filter((x) => x.id !== b.id))}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {books.length < MAX_OPTIONS ? (
            <BookCombobox
              label={books.length === 0 ? "Add a book" : "Add another book"}
              help={
                club
                  ? "When the poll closes, the club starts reading the winner. Every member gets a seat."
                  : undefined
              }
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
          {count < MAX_OPTIONS ? (
            <div>
              <button
                type="button"
                onClick={() => setCount((n) => n + 1)}
                className="fx-club-schedule-btn-2"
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
            onChange={(e) => setVoting(e.target.value as Voting)}
          >
            <option value="single">One choice each</option>
            <option value="irv">Ranked: put the choices in order</option>
            <option value="several">Pick several</option>
          </select>
          {voting === "irv" ? (
            <p className="cap-text" data-size="small" data-tone="muted">
              The choice with the fewest first places is struck out and its ballots move to their
              next choice, until one has more than half.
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
            max={MAX_OPTIONS - 1}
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
          The poll closes itself then. Leave it empty to close it yourself. Votes are secret: nobody
          sees who chose what.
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
