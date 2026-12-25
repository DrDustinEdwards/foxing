// The fields of a read, shared by "Start a read" and the leader's Details: one set of inputs and one way to read them back.
import { MONEY_OPEN } from "@foxing/client/not-open";
import {
  EVERY_DAY,
  fieldsOfRead,
  JOINING_HELP,
  NEW_READ,
  QUESTIONS_MAX,
  REFUND_FEE,
} from "@foxing/client/read-form";
import type { BookRef, ReadInfo, ReadPace } from "@foxing/types";
import { NativeSelect } from "capsomer/react/select-native";
import { useState } from "react";
import { BookCombobox } from "../book-combobox";
import { Check, Field, INPUT, TextBox } from "../form-fields";
import { ListingForm } from "./listing-form";
import "~/styles/clubs.css";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type Picked = Pick<BookRef, "id" | "title" | "author">;

export function AboutField({ about }: { about?: string | null }) {
  return (
    <TextBox
      id="about"
      label="About"
      help="Who it is for and how you will lead it."
      value={about}
    />
  );
}

/** What a person meets on joining: the rules they agree to, the leader's questions, and a welcome once they have a seat. */
function JoiningFields({
  from,
}: {
  from?: { rules: string | null; joinQuestions: string[]; welcome: string | null };
}) {
  return (
    <>
      <TextBox id="rules" label="Rules" help={JOINING_HELP.rules} value={from?.rules} />
      <TextBox
        id="joinQuestions"
        label="Questions for people who join"
        help={JOINING_HELP.joinQuestions}
        value={from?.joinQuestions.join("\n")}
        maxLength={QUESTIONS_MAX}
      />
      <TextBox
        id="welcome"
        label="Welcome message"
        help={JOINING_HELP.welcome}
        value={from?.welcome}
      />
    </>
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
  club,
}: {
  read?: ReadInfo;
  bookFixed?: boolean;
  hasChapters?: boolean;
  /** A book club picking its next book: only the book is asked for, and the rest is folded away with the club's defaults. */
  club?: boolean;
}) {
  const [book, setBook] = useState<Picked | null>(read?.book ?? null);
  const [adding, setAdding] = useState(false);
  const [selfPaced, setSelfPaced] = useState(read?.selfPaced ?? !!club);
  // Who finds a club's read and who is let in are the club's to say, so its form does not ask.
  const clubs = club || !!read?.club;
  const was = read ? fieldsOfRead(read) : NEW_READ;
  const [priceKind, setPriceKind] = useState<string>(was.priceKind);
  const pace: ReadPace = read?.pace ?? { chaptersPerOpening: 1, weekdays: EVERY_DAY };

  const more = (
    <>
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
          <legend className="fx-field-label">On these days</legend>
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

      {/* Every member of a club has a seat in what it reads, so its read has no seat limit and no mark of its own. */}
      {clubs ? null : (
        <>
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
          <Check
            name="adultsOnly"
            label="For adults: readers confirm they are 18 or older"
            on={read?.adultsOnly}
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
        </>
      )}

      {/* Offered once paid reads are open; a read that already has a price keeps its fields. */}
      {MONEY_OPEN || was.priceKind !== "free" ? (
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
            <Field id="priceDollars" label="US dollars" help={REFUND_FEE}>
              <input
                id="priceDollars"
                aria-describedby="priceDollars-help"
                name="priceDollars"
                type="number"
                min={1}
                max={10000}
                step="0.01"
                required
                defaultValue={was.priceDollars}
                className="cap-input py-2 fx-lead-short"
              />
            </Field>
          )}
        </div>
      ) : null}
    </>
  );

  return (
    <>
      <Field
        id="title"
        label="Title"
        help={club ? "Leave it empty to use the book's title." : undefined}
      >
        <input
          id="title"
          name="title"
          required={!club}
          maxLength={120}
          defaultValue={read?.title}
          className={INPUT}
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
                : club
                  ? "Every member of the club gets a seat."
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

      {club ? (
        <details className="cap-stack" data-gap="5">
          <summary className="cap-text" data-face="ui">
            Dates or a price (all optional)
          </summary>
          {more}
        </details>
      ) : (
        more
      )}
      {/* A book club's read is joined through the club, which has its own rules, questions and welcome. */}
      {clubs ? null : <JoiningFields from={read} />}
    </>
  );
}
