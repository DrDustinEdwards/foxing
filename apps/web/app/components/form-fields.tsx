// The labelled fields every longer form is made of: a field with its help, a tick box, and a box for longer text.

export const INPUT = "cap-input py-2 fx-full";

export function Field({
  id,
  label,
  help,
  children,
}: {
  id: string;
  label: string;
  /** Its paragraph has the id `<id>-help`, for the input's aria-describedby. */
  help?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="cap-field">
      <label htmlFor={id} className="block fx-field-label">
        {label}
      </label>
      {children}
      {help ? <Help id={`${id}-help`}>{help}</Help> : null}
    </div>
  );
}

export const Help = ({ id, children }: { id?: string; children: React.ReactNode }) => (
  <p id={id} className="cap-text" data-size="small" data-tone="dim" data-face="ui">
    {children}
  </p>
);

export function TextBox({
  id,
  label,
  help,
  value,
  maxLength = 5000,
}: {
  id: string;
  label: string;
  help: string;
  value?: string | null;
  maxLength?: number;
}) {
  return (
    <Field id={id} label={label} help={help}>
      <textarea
        id={id}
        name={id}
        rows={3}
        maxLength={maxLength}
        defaultValue={value ?? ""}
        aria-describedby={`${id}-help`}
        className={INPUT}
      />
    </Field>
  );
}

export function Check({ name, label, on }: { name: string; label: string; on?: boolean }) {
  return (
    <label
      className="cap-text cap-cluster"
      data-size="small"
      data-tone="muted"
      data-face="ui"
      data-gap="3"
    >
      <input type="checkbox" name={name} defaultChecked={on} className="fx-tick" />
      {label}
    </label>
  );
}
