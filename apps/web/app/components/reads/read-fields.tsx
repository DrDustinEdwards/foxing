// The fields of a read, shared by "Start a read" and the leader's Details: one set of inputs and one way to read them back.
import type { BookRef, CreateReadInput, ReadInfo, ReadPace, UpdateReadInput } from "@foxing/types";
import { NativeSelect } from "capsomer/react/select-native";
import { useState } from "react";
import { BookCombobox } from "../book-combobox";
import { ListingForm } from "./listing-form";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

type Picked = Pick<BookRef, "id" | "title" | "author">;

/** For a confirm dialog, which stays open only when its action throws: the hook has put the reason on the page behind it. */
export function must(done: unknown): void {
  if (!done) throw new Error("That did not work. Close this to see why.");
}

export function Field({
  id,
  label,
  help,
  children,
}: {
  id: string;
  label: string;
  help?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="cap-field">
      <label htmlFor={id} className="block fx-club-new-field">
        {label}
      </label>
      {children}
      {help ? (
        <p id={`${id}-help`} className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {help}
        </p>
      ) : null}
    </div>
  );
}

export function AboutField({ about }: { about?: string | null }) {
  return (
    <Field id="about" label="About" help="Who it is for and how you will lead it.">
      <textarea
        id="about"
        name="about"
        rows={3}
        maxLength={5000}
        defaultValue={about ?? ""}
        aria-describedby="about-help"
        className="cap-input py-2 fx-club-new-input"
      />
    </Field>
  );
}

function Check({ name, label, on }: { name: string; label: string; on?: boolean }) {
  return (
    <label
      className="cap-text cap-cluster"
      data-size="small"
      data-tone="muted"
      data-face="ui"
      data-gap="3"
    >
      <input type="checkbox" name={name} defaultChecked={on} className="fx-club-new-input-2" />
      {label}
    </label>
  );
}

/**
 * `read` fills the fields when editing. `bookFixed` is a published read, whose book stays. Uncontrolled inputs, read back by
 * `readFieldsFrom`; only the book and the two choices that show or hide other fields are state.
 */
export function ReadFields({
  read,
  bookFixed,
  hasChapters,
}: {
  read?: ReadInfo;
  bookFixed?: boolean;
  hasChapters?: boolean;
}) {
  const [book, setBook] = useState<Picked | null>(read?.book ?? null);
  const [adding, setAdding] = useState(false);
  const [selfPaced, setSelfPaced] = useState(read?.selfPaced ?? false);
  const [priceKind, setPriceKind] = useState<string>(read?.price?.kind ?? "free");
  const pace: ReadPace = read?.pace ?? { chaptersPerOpening: 1, weekdays: EVERY_DAY };

  return (
    <>
      <Field id="title" label="Title">
        <input
          id="title"
          name="title"
          required
          maxLength={120}
          defaultValue={read?.title}
          className="cap-input py-2 fx-club-new-input"
        />
      </Field>
      <AboutField about={read?.about} />

      <div className="cap-stack" data-gap="2">
        <input type="hidden" name="bookId" value={book?.id ?? ""} />
        {book ? (
          <p className="cap-text">
            <strong>{book.title}</strong>
            <span data-tone="dim"> by {book.author}</span>
          </p>
        ) : null}
        {bookFixed ? null : (
          <BookCombobox
            listings
            label={book ? "Change the book" : "Book"}
            help={
              hasChapters
                ? "Changing the book clears the schedule and every intro."
                : "You can choose it later."
            }
            onPick={setBook}
          />
        )}
        {bookFixed ? null : (
          <div>
            <button
              type="button"
              className="cap-btn"
              data-variant="link"
              aria-expanded={adding}
              onClick={() => setAdding(!adding)}
            >
              The book is not on Foxing
            </button>
          </div>
        )}
        {adding && !bookFixed ? (
          <ListingForm
            onMade={(made) => {
              setBook(made);
              setAdding(false);
            }}
          />
        ) : null}
      </div>

      <div className="cap-cluster" data-gap="5" data-align="end">
        <Field id="startsOn" label="First chapter opens on">
          <input
            id="startsOn"
            name="startsOn"
            type="date"
            defaultValue={read?.startsOn ?? ""}
            className="cap-input py-2 fx-lead-short"
          />
        </Field>
        <Field id="openTime" label="At">
          <input
            id="openTime"
            name="openTime"
            type="time"
            required
            defaultValue={read?.openTime ?? "06:00"}
            className="cap-input py-2 fx-lead-short"
          />
        </Field>
      </div>
      {read ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          Times are in {read.timezone.replaceAll("_", " ")}. Each reader sees them in their own.
        </p>
      ) : null}

      <Field id="pacing" label="Chapters open">
        <NativeSelect
          id="pacing"
          name="pacing"
          value={selfPaced ? "self" : "paced"}
          onChange={(e) => setSelfPaced(e.target.value === "self")}
          options={[
            { value: "paced", label: "A few at a time, on the days you choose" },
            { value: "self", label: "All at once: readers go at their own pace" },
          ]}
        />
      </Field>
      {selfPaced ? null : (
        <fieldset className="cap-stack" data-gap="3">
          <legend className="fx-club-new-field">On these days</legend>
          <div className="cap-cluster" data-gap="4">
            {WEEKDAYS.map((day, i) => (
              <Check
                key={day}
                name={`weekday${i + 1}`}
                label={day}
                on={pace.weekdays.includes(i + 1)}
              />
            ))}
          </div>
          <Field id="chaptersPerOpening" label="Chapters each time">
            <input
              id="chaptersPerOpening"
              name="chaptersPerOpening"
              type="number"
              min={1}
              max={50}
              required
              defaultValue={pace.chaptersPerOpening}
              className="cap-input py-2 fx-lead-short"
            />
          </Field>
        </fieldset>
      )}

      <Field id="visibility" label="Who can find it">
        <NativeSelect
          id="visibility"
          name="visibility"
          defaultValue={read?.visibility ?? "public"}
          options={[
            { value: "public", label: "Listed: anyone can find it" },
            { value: "private", label: "Link only: people you send the link to" },
          ]}
        />
      </Field>
      <Check
        name="memberApproval"
        label="Approve each reader before they join"
        on={read?.memberApproval}
      />
      <Field id="seatLimit" label="Seat limit" help="Leave empty for no limit.">
        <input
          id="seatLimit"
          aria-describedby="seatLimit-help"
          name="seatLimit"
          type="number"
          min={1}
          max={2000}
          defaultValue={read?.seatLimit ?? ""}
          className="cap-input py-2 fx-lead-short"
        />
      </Field>

      <div className="cap-cluster" data-gap="5" data-align="end">
        <Field id="priceKind" label="Price">
          <NativeSelect
            id="priceKind"
            name="priceKind"
            value={priceKind}
            onChange={(e) => setPriceKind(e.target.value)}
            options={[
              { value: "free", label: "Free" },
              { value: "once", label: "One payment" },
              { value: "monthly", label: "Monthly" },
            ]}
          />
        </Field>
        {priceKind === "free" ? null : (
          <Field id="priceDollars" label="US dollars">
            <input
              id="priceDollars"
              name="priceDollars"
              type="number"
              min={1}
              max={10000}
              step="0.01"
              required
              defaultValue={read?.price ? read.price.cents / 100 : ""}
              className="cap-input py-2 fx-lead-short"
            />
          </Field>
        )}
      </div>
    </>
  );
}

/** The form's fields as the API takes them. A cleared field is null, which an update reads as "clear it"; a new read leaves those out. */
export function readFieldsFrom(form: FormData): UpdateReadInput & { title: string } {
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const selfPaced = form.get("pacing") === "self";
  const weekdays = EVERY_DAY.filter((day) => form.get(`weekday${day}`) === "on");
  const kind = text("priceKind");
  return {
    title: text("title"),
    about: text("about") || null,
    bookId: text("bookId") || undefined,
    startsOn: text("startsOn") || null,
    openTime: text("openTime") || undefined,
    selfPaced,
    pace: selfPaced
      ? undefined
      : {
          chaptersPerOpening: Number(text("chaptersPerOpening")) || 1,
          weekdays,
        },
    visibility: form.get("visibility") === "private" ? ("private" as const) : ("public" as const),
    memberApproval: form.get("memberApproval") === "on",
    seatLimit: Number(text("seatLimit")) || null,
    price:
      kind === "once" || kind === "monthly"
        ? { cents: Math.round(Number(text("priceDollars")) * 100), currency: "usd", kind }
        : null,
  };
}

/** What the form may not send, in words for its leader; null when it may. */
export function fieldsProblem(fields: UpdateReadInput): string | null {
  if (fields.pace?.weekdays.length === 0) return "Tick a day or more for chapters to open on.";
  return null;
}

/** The read's fields as the form would send them unchanged, so a save sends only what its leader changed. */
function fieldsOf(read: ReadInfo): ReturnType<typeof readFieldsFrom> {
  return {
    title: read.title,
    about: read.about,
    bookId: read.book?.id,
    startsOn: read.startsOn,
    openTime: read.openTime,
    selfPaced: read.selfPaced,
    pace: read.selfPaced
      ? undefined
      : (read.pace ?? { chaptersPerOpening: 1, weekdays: EVERY_DAY }),
    visibility: read.visibility,
    memberApproval: read.memberApproval,
    seatLimit: read.seatLimit,
    price: read.price,
  };
}

/** Only the fields the leader changed: an old form left open does not write back what someone else has since changed. */
export function changedFields(form: FormData, read: ReadInfo): UpdateReadInput {
  const was = fieldsOf(read);
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return Object.fromEntries(
    Object.entries(readFieldsFrom(form)).filter(
      ([key, value]) => !same(value, was[key as keyof typeof was]),
    ),
  );
}

/** A new read takes no nulls: an empty field is left out. */
export function newReadFrom(form: FormData, timezone: string): CreateReadInput {
  const fields = Object.fromEntries(
    Object.entries(readFieldsFrom(form)).filter(([, value]) => value !== null),
  );
  return { ...(fields as Omit<CreateReadInput, "timezone">), timezone };
}
