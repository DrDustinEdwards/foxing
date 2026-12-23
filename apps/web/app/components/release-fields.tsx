import type { RightsBasis } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { NativeSelect } from "capsomer/react/select-native";
import { BOOK_LANGUAGES, RIGHTS_BASIS_LABELS, RIGHTS_CONFIRMATION } from "~/lib/release-rights";

/** A submitted form's fields as trimmed text; the page does not reload. */
export function submitted(e: React.FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const form = new FormData(e.currentTarget);
  return {
    text: (name: string) => String(form.get(name) ?? "").trim(),
    ticked: (name: string) => form.get(name) === "on",
  };
}

/** The head of a writer's screen under Your books. */
export function WriteHeading({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="cap-stack" data-gap="2">
      <p className="cap-text" data-size="small" data-face="ui">
        <Link to="/write">Your books</Link>
      </p>
      <h1 className="cap-title" data-size="1">
        {title}
      </h1>
      {children ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {children}
        </p>
      ) : null}
    </div>
  );
}

export function Field({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="cap-field">
      <label htmlFor={id} className="block fx-club-new-field">
        {label}
      </label>
      {children}
    </div>
  );
}

export function Tick({ name, label, checked }: { name: string; label: string; checked?: boolean }) {
  return (
    <label
      className="cap-text cap-cluster"
      data-size="small"
      data-tone="muted"
      data-face="ui"
      data-gap="3"
    >
      <input type="checkbox" name={name} defaultChecked={checked} className="fx-club-new-input-2" />
      {label}
    </label>
  );
}

const INPUT = "cap-input py-2 fx-club-new-input";

/** A book's title, cover name and description, for a new release and a kept one. */
export function DetailsFields({
  title,
  author,
  description,
}: {
  title?: string;
  author?: string;
  description?: string;
}) {
  return (
    <>
      <Field id="title" label="Title">
        <input
          id="title"
          name="title"
          required
          maxLength={300}
          defaultValue={title}
          className={INPUT}
        />
      </Field>
      <Field id="author" label="Name on the cover">
        <input
          id="author"
          name="author"
          required
          maxLength={200}
          defaultValue={author}
          className={INPUT}
        />
      </Field>
      <Field id="description" label="Description">
        <textarea
          id="description"
          name="description"
          rows={3}
          maxLength={4000}
          defaultValue={description}
          className={INPUT}
        />
      </Field>
    </>
  );
}

export function AiAllowed({ checked }: { checked?: boolean }) {
  return (
    <Tick
      name="aiAllowed"
      label="Let Foxing's AI helper read this book to help its readers"
      checked={checked}
    />
  );
}

export function LanguageField() {
  return (
    <Field id="language" label="Language">
      <NativeSelect id="language" name="language" defaultValue="en" options={BOOK_LANGUAGES} />
    </Field>
  );
}

/** The basis, the writer's own statement of it, and what stating it confirms. */
export function RightsFields({ basis, statement }: { basis?: RightsBasis; statement?: string }) {
  return (
    <>
      {(Object.keys(RIGHTS_BASIS_LABELS) as RightsBasis[]).map((b) => (
        <label
          key={b}
          className="cap-text cap-cluster"
          data-size="small"
          data-face="ui"
          data-gap="3"
        >
          <input type="radio" name="basis" value={b} required defaultChecked={basis === b} />
          {RIGHTS_BASIS_LABELS[b]}
        </label>
      ))}
      <Field id="statement" label="In your words. For a license, say who gave it and when.">
        <textarea
          id="statement"
          name="statement"
          required
          rows={3}
          maxLength={2000}
          defaultValue={statement}
          className={INPUT}
        />
      </Field>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        {RIGHTS_CONFIRMATION}
      </p>
    </>
  );
}
