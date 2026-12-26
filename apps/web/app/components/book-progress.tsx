import { FORMATS, placeWords, useProgressForm } from "@foxing/client/progress-form";
import type { BookFormat, MyBookState } from "@foxing/types";
import { NativeSelect } from "capsomer/react/select-native";
import { useId, useState } from "react";
import { Field, INPUT } from "./form-fields";
import { FormError, Status } from "./ui";

type Props = {
  bookId: string;
  title: string;
  mine: MyBookState;
  /** The book's own page count, where Foxing knows one. */
  pageCount: number | null;
};

function ProgressForm({ bookId, mine, pageCount, onSaved }: Props & { onSaved: () => void }) {
  const form = useProgressForm(bookId, mine, pageCount);
  const id = useId();
  const { fields, words } = form;
  // A time has a colon in it, so only the page boxes ask a phone for its number keys.
  const keys = fields.format === "audiobook" ? "text" : "numeric";
  return (
    <form
      className="cap-stack"
      data-gap="3"
      onSubmit={(e) => {
        e.preventDefault();
        void form.save().then((saved) => saved && onSaved());
      }}
    >
      <Field id={`${id}-format`} label="How you are reading it">
        <NativeSelect
          id={`${id}-format`}
          value={fields.format ?? ""}
          onChange={(e) => form.setFormat(e.target.value as BookFormat)}
          options={[
            ...(fields.format ? [] : [{ value: "", label: "Choose one", disabled: true }]),
            ...FORMATS,
          ]}
        />
      </Field>
      <Field id={`${id}-at`} label={words.at}>
        <input
          id={`${id}-at`}
          className={INPUT}
          inputMode={keys}
          value={fields.at}
          onChange={(e) => form.set({ at: e.target.value })}
        />
      </Field>
      <Field id={`${id}-total`} label={words.total} help={words.help}>
        <input
          id={`${id}-total`}
          className={INPUT}
          inputMode={keys}
          value={fields.total}
          aria-describedby={words.help ? `${id}-total-help` : undefined}
          onChange={(e) => form.set({ total: e.target.value })}
        />
      </Field>
      <button type="submit" disabled={form.pending} className="cap-btn" data-variant="primary">
        Save
      </button>
      <Status>{form.pending ? "Saving..." : null}</Status>
      <FormError error={form.error} />
    </form>
  );
}

/**
 * On the page of a book on the reader's shelf that Foxing holds no text for: how far they are, and the form that says it by hand.
 * Loaded on its own, as the rest of what only a signed-in reader sees.
 */
export default function BookProgress(props: Props) {
  const [open, setOpen] = useState(false);
  const { mine, title } = props;
  const place = placeWords(mine, props.pageCount);
  return (
    <div className="cap-stack" data-gap="3">
      {place ? (
        <>
          <progress
            className="fx-progress"
            aria-label={`${title}: reading progress`}
            value={Math.min(100, mine.progressPct)}
            max={100}
          />
          <span className="fx-small-dim">{place}</span>
        </>
      ) : null}
      <button
        type="button"
        className="cap-btn fx-wide"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? "Cancel" : "Update progress"}
      </button>
      {open ? <ProgressForm {...props} onSaved={() => setOpen(false)} /> : null}
    </div>
  );
}
