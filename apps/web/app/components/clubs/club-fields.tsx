import {
  CLUB_DUES,
  CLUB_HELP,
  type ClubDraft,
  type ClubLeading,
  clubDraft,
  MEMBERS_MAY,
} from "@foxing/client/club-form";
import { LEADER_SHARE_PERCENT } from "@foxing/core/billing/config";
import { CLUB_MEMBER_CAN, GENRES } from "@foxing/types";
import type { BookClubCard } from "@foxing/types";
import { NativeSelect } from "capsomer/react/select-native";

// Its own small field, not the read form's: that file brings the book search with it, which starting a club does not need.
function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="cap-field">
      <label htmlFor={id} className="block fx-club-new-field">
        {label}
      </label>
      {children}
    </div>
  );
}

const Help = ({ id, children }: { id: string; children: React.ReactNode }) => (
  <p id={id} className="cap-text" data-size="small" data-tone="dim" data-face="ui">
    {children}
  </p>
);

function Tick({ name, on, children }: { name: string; on?: boolean; children: React.ReactNode }) {
  return (
    <label
      className="cap-text cap-cluster"
      data-size="small"
      data-tone="muted"
      data-face="ui"
      data-gap="3"
    >
      <input type="checkbox" name={name} defaultChecked={on} className="fx-club-new-input-2" />
      {children}
    </label>
  );
}

/** A club's own fields, for making one and for its leader's edit. Uncontrolled inputs, read back by `clubDraftFrom`. */
export function ClubFields({ club, leading }: { club?: BookClubCard; leading?: ClubLeading }) {
  const was = clubDraft(club, leading);
  return (
    <>
      <Field id="name" label="Name">
        <input
          id="name"
          name="name"
          required
          maxLength={120}
          defaultValue={was.name}
          className="cap-input py-2 fx-club-new-input"
        />
      </Field>
      <Field id="about" label="About">
        <textarea
          id="about"
          name="about"
          rows={3}
          maxLength={5000}
          defaultValue={was.about}
          aria-describedby="about-help"
          className="cap-input py-2 fx-club-new-input"
        />
        <Help id="about-help">{CLUB_HELP.about}</Help>
      </Field>
      <Field id="visibility" label="Who can find it">
        <NativeSelect
          id="visibility"
          name="visibility"
          defaultValue={was.visibility}
          options={[
            { value: "public", label: "Listed: anyone can find it" },
            { value: "private", label: "Link only: people you send the link to" },
          ]}
        />
      </Field>
      <fieldset className="cap-stack" data-gap="2">
        <legend className="block fx-club-new-field">What you read</legend>
        <div className="cap-cluster" data-gap="4">
          {GENRES.map((g) => (
            <Tick key={g.slug} name={`genre-${g.slug}`} on={was.genres.includes(g.slug)}>
              {g.label}
            </Tick>
          ))}
        </div>
        <Help id="genres-help">{CLUB_HELP.genres}</Help>
      </fieldset>
      <Field id="priceKind" label="Dues">
        <NativeSelect
          id="priceKind"
          name="priceKind"
          defaultValue={was.priceKind}
          options={CLUB_DUES}
        />
      </Field>
      <Field id="priceDollars" label="Amount in US dollars">
        <input
          id="priceDollars"
          name="priceDollars"
          inputMode="decimal"
          defaultValue={was.priceDollars}
          aria-describedby="price-help"
          className="cap-input py-2 fx-club-new-input"
        />
        <p id="price-help" className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          Left at Free, the amount is ignored. Dues need payouts set up first; you keep{" "}
          {LEADER_SHARE_PERCENT}% after the card fee.
        </p>
      </Field>
      <Tick name="memberApproval" on={was.memberApproval}>
        Approve each person before they join
      </Tick>
      <Tick name="adultsOnly" on={was.adultsOnly}>
        For adults: joining asks people to say they are 18 or over
      </Tick>
      <Field id="goalBooks" label="Books to finish this year">
        <input
          id="goalBooks"
          name="goalBooks"
          type="number"
          min={1}
          max={366}
          inputMode="numeric"
          defaultValue={was.goalBooks}
          aria-describedby="goal-help"
          className="cap-input py-2 fx-club-new-input"
        />
        <Help id="goal-help">{CLUB_HELP.goalBooks}</Help>
      </Field>
      <Field id="rules" label="Rules">
        <textarea
          id="rules"
          name="rules"
          rows={3}
          maxLength={5000}
          defaultValue={was.rules}
          aria-describedby="rules-help"
          className="cap-input py-2 fx-club-new-input"
        />
        <Help id="rules-help">{CLUB_HELP.rules}</Help>
      </Field>
      <Field id="joinQuestions" label="Questions for people who join">
        <textarea
          id="joinQuestions"
          name="joinQuestions"
          rows={3}
          defaultValue={was.joinQuestions}
          aria-describedby="questions-help"
          className="cap-input py-2 fx-club-new-input"
        />
        <Help id="questions-help">{CLUB_HELP.joinQuestions}</Help>
      </Field>
      <Field id="welcome" label="Welcome">
        <textarea
          id="welcome"
          name="welcome"
          rows={3}
          maxLength={5000}
          defaultValue={was.welcome}
          aria-describedby="welcome-help"
          className="cap-input py-2 fx-club-new-input"
        />
        <Help id="welcome-help">{CLUB_HELP.welcome}</Help>
      </Field>
      <fieldset className="cap-stack" data-gap="2">
        <legend className="block fx-club-new-field">Every member may</legend>
        {MEMBERS_MAY.map(({ can, label }) => (
          <Tick key={can} name={`can-${can}`} on={was.memberCan.includes(can)}>
            {label}
          </Tick>
        ))}
      </fieldset>
    </>
  );
}

/** The form as it is typed, for `clubInputFrom` and `newClubFrom`. */
export function clubDraftFrom(form: FormData): ClubDraft {
  const text = (name: string) => String(form.get(name) ?? "");
  const on = (name: string) => form.get(name) === "on";
  return {
    name: text("name"),
    about: text("about"),
    visibility: text("visibility") === "private" ? "private" : "public",
    memberApproval: on("memberApproval"),
    adultsOnly: on("adultsOnly"),
    genres: GENRES.filter((g) => on(`genre-${g.slug}`)).map((g) => g.slug),
    priceKind: CLUB_DUES.find((d) => d.value === text("priceKind"))?.value ?? "free",
    priceDollars: text("priceDollars"),
    goalBooks: text("goalBooks"),
    rules: text("rules"),
    joinQuestions: text("joinQuestions"),
    welcome: text("welcome"),
    memberCan: CLUB_MEMBER_CAN.filter((can) => on(`can-${can}`)),
  };
}
