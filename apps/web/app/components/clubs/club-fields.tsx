import {
  CLUB_DUES,
  CLUB_HELP,
  type ClubDraft,
  type ClubLeading,
  clubDraft,
  MEMBERS_MAY,
} from "@foxing/client/club-form";
import { MONEY_OPEN } from "@foxing/client/not-open";
import { LEADER_SHARE_PERCENT } from "@foxing/core/billing/config";
import { CLUB_MEMBER_CAN, GENRES } from "@foxing/types";
import type { BookClubCard } from "@foxing/types";
import { NativeSelect } from "capsomer/react/select-native";
import { QUESTIONS_MAX, REFUND_FEE } from "@foxing/client/read-form";
import { typedIn } from "~/lib/read-form";
import { Check, Field, Help, INPUT, TextBox } from "../form-fields";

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
          className={INPUT}
        />
      </Field>
      <TextBox id="about" label="About" help={CLUB_HELP.about} value={was.about} />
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
      <fieldset className="cap-stack" data-gap="2" aria-describedby="genres-help">
        <legend className="block fx-field-label">What you read</legend>
        <div className="cap-cluster" data-gap="4">
          {GENRES.map((g) => (
            <Check
              key={g.slug}
              name={`genre-${g.slug}`}
              label={g.label}
              on={was.genres.includes(g.slug)}
            />
          ))}
        </div>
        <Help id="genres-help">{CLUB_HELP.genres}</Help>
      </fieldset>
      {/* Offered once dues are open; a club that already has dues keeps its fields. */}
      {MONEY_OPEN || was.priceKind !== "free" ? (
        <>
          <Field id="priceKind" label="Dues">
            <NativeSelect
              id="priceKind"
              name="priceKind"
              defaultValue={was.priceKind}
              options={CLUB_DUES}
            />
          </Field>
          <Field
            id="priceDollars"
            label="Amount in US dollars"
            help={`Left at Free, the amount is ignored. Dues need payouts set up first; you keep ${LEADER_SHARE_PERCENT}% after the card fee. ${REFUND_FEE}`}
          >
            <input
              id="priceDollars"
              name="priceDollars"
              inputMode="decimal"
              defaultValue={was.priceDollars}
              aria-describedby="priceDollars-help"
              className={INPUT}
            />
          </Field>
        </>
      ) : null}
      <Check
        name="memberApproval"
        label="Approve each person before they join"
        on={was.memberApproval}
      />
      <Check
        name="adultsOnly"
        label="For adults: joining asks people to say they are 18 or older"
        on={was.adultsOnly}
      />
      <Field id="goalBooks" label="Books to finish this year" help={CLUB_HELP.goalBooks}>
        <input
          id="goalBooks"
          name="goalBooks"
          type="number"
          min={1}
          max={366}
          inputMode="numeric"
          defaultValue={was.goalBooks}
          aria-describedby="goalBooks-help"
          className={INPUT}
        />
      </Field>
      <TextBox id="rules" label="Rules" help={CLUB_HELP.rules} value={was.rules} />
      <TextBox
        id="joinQuestions"
        label="Questions for people who join"
        help={CLUB_HELP.joinQuestions}
        value={was.joinQuestions}
        maxLength={QUESTIONS_MAX}
      />
      <TextBox id="welcome" label="Welcome" help={CLUB_HELP.welcome} value={was.welcome} />
      <fieldset className="cap-stack" data-gap="2">
        <legend className="block fx-field-label">Every member may</legend>
        {MEMBERS_MAY.map(({ can, label }) => (
          <Check key={can} name={`can-${can}`} label={label} on={was.memberCan.includes(can)} />
        ))}
      </fieldset>
    </>
  );
}

/** The form as it is typed, for `clubChanges` and `newClubFrom`. */
export function clubDraftFrom(form: FormData): ClubDraft {
  const text = typedIn(form);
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
