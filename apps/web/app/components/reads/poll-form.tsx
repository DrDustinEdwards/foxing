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
import { NativeSelect } from "capsomer/react/select-native";
import { Field, INPUT } from "~/components/form-fields";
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
  // The typed or dated choices, two at least; another kind of choice starts them again.
  const [options, setOptions] = useState(["", ""]);
  const count = options.length;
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
      <Field id={`${id}-title`} label="Poll question">
        <input id={`${id}-title`} name="title" required maxLength={240} className={INPUT} />
      </Field>
      <Field id={`${id}-kind`} label="What are the choices?">
        <NativeSelect
          id={`${id}-kind`}
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as PollKind);
            setOptions(["", ""]);
          }}
          options={[...POLL_KINDS]}
        />
      </Field>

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
                    className="fx-text-btn"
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
          {options.map((value, i) => {
            const name = `${kind === "dates" ? "Date" : "Option"} ${i + 1}`;
            return (
              // By place: the field name opt{i} is positional too, and each box holds what `options` says.
              <Field key={i} id={`${id}-opt${i}`} label={name}>
                <div className="cap-cluster" data-gap="3">
                  <input
                    id={`${id}-opt${i}`}
                    name={`opt${i}`}
                    type={kind === "dates" ? "datetime-local" : "text"}
                    required={i < 2}
                    maxLength={240}
                    value={value}
                    onChange={(e) =>
                      setOptions((list) => list.map((was, at) => (at === i ? e.target.value : was)))
                    }
                    className="cap-input cap-grow"
                  />
                  {count > 2 ? (
                    <button
                      type="button"
                      className="fx-text-btn"
                      onClick={() => setOptions((list) => list.filter((_, at) => at !== i))}
                    >
                      Remove<span className="cap-sr-only"> {name}</span>
                    </button>
                  ) : null}
                </div>
              </Field>
            );
          })}
          {count < MAX_POLL_OPTIONS ? (
            <div>
              <button
                type="button"
                onClick={() => setOptions((list) => [...list, ""])}
                className="fx-text-btn"
              >
                {kind === "dates" ? "Add date" : "Add option"}
              </button>
            </div>
          ) : null}
        </div>
      )}

      {kind === "yesno" ? null : (
        <Field
          id={`${id}-voting`}
          label="How do people vote?"
          help={voting === "irv" ? POLL_HELP.ranked : undefined}
        >
          <NativeSelect
            id={`${id}-voting`}
            value={voting}
            onChange={(e) => setVoting(e.target.value as PollVoting)}
            aria-describedby={voting === "irv" ? `${id}-voting-help` : undefined}
            options={[...POLL_VOTING]}
          />
        </Field>
      )}
      {kind !== "yesno" && voting === "several" ? (
        <Field id={`${id}-max`} label="How many can each person pick?">
          <input
            id={`${id}-max`}
            name="max"
            type="number"
            min={2}
            max={Math.max(2, kind === "books" ? books.length : count)}
            defaultValue={2}
            required
            className={INPUT}
          />
        </Field>
      ) : null}
      <Field id={`${id}-closes`} label="Closes (optional)" help={POLL_HELP.closes}>
        <input
          id={`${id}-closes`}
          name="closes"
          type="datetime-local"
          aria-describedby={`${id}-closes-help`}
          className={INPUT}
        />
      </Field>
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
