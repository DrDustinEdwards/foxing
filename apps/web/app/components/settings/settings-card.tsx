import { useHydrated } from "capsomer/react/hooks";
import { useId } from "react";
import { FormError, Status } from "~/components/ui";
import "~/styles/account.css";

export function ToggleRow({
  checked,
  onChange,
  label,
  second,
  caption,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  /** A second switch on the same row, each then captioned (for example Alert and Email). */
  second?: {
    caption: string;
    checked: boolean;
    disabled?: boolean;
    onChange: (next: boolean) => void;
  };
  caption?: string;
}) {
  // Each switch is named by the row's words, then its own: the row's label flips the first one when pressed.
  const id = useId();
  const toggle = (
    at: "first" | "second",
    name: string | undefined,
    on: boolean,
    set: (next: boolean) => void,
    off?: boolean,
  ) => (
    <label className="cap-switch">
      {name ? (
        <span
          id={`${id}-${at}-name`}
          className="cap-text"
          data-size="small"
          data-tone="muted"
          data-face="ui"
        >
          {name}
        </span>
      ) : null}
      <input
        id={`${id}-${at}`}
        type="checkbox"
        role="switch"
        aria-checked={on}
        aria-labelledby={name ? `${id}-label ${id}-${at}-name` : `${id}-label`}
        checked={on}
        disabled={off}
        onChange={(e) => set(e.target.checked)}
      />
    </label>
  );
  return (
    <div className="items-start fx-settings-card-card">
      <div>
        <label
          id={`${id}-label`}
          htmlFor={`${id}-first`}
          className="cap-text"
          data-size="small"
          data-tone="ink"
          data-weight="strong"
          data-face="ui"
        >
          {label}
        </label>
      </div>
      {/* Capsomer's switch, sky blue when on. */}
      <div className="cap-cluster" data-gap="4">
        {toggle("first", caption, checked, onChange)}
        {second
          ? toggle("second", second.caption, second.checked, second.onChange, second.disabled)
          : null}
      </div>
    </div>
  );
}

export function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="cap-card">
      <h2 className="cap-title" data-size="4">
        {title}
      </h2>
      <div className="cap-stack">{children}</div>
    </section>
  );
}

export const inputClass = "cap-input fx-input-ground";

/** A settings form's submit button, done note and error; the button waits for hydration because a press before it sends a plain GET. */
export function SubmitRow({
  pending,
  disabled = pending,
  label,
  pendingLabel,
  done,
  error,
}: {
  pending: boolean;
  disabled?: boolean;
  label: string;
  pendingLabel: string;
  done: string | null;
  error: string | null;
}) {
  const hydrated = useHydrated();
  return (
    <>
      <div className="cap-cluster" data-gap="4">
        <button type="submit" disabled={disabled || !hydrated} className="cap-btn">
          {pending ? pendingLabel : label}
        </button>
        <Status>{done}</Status>
      </div>
      <FormError error={error} />
    </>
  );
}
