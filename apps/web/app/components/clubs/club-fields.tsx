import { LEADER_SHARE_PERCENT } from "@foxing/core/billing/config";
import { CLUB_MEMBER_CAN, GENRES } from "@foxing/types";
import type { BookClubCard, BookClubMemberPage, ClubMemberCan, ReadPrice } from "@foxing/types";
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

const MAY: Record<ClubMemberCan, string> = {
  post: "Start a discussion",
  poll: "Start a poll",
  schedule: "Schedule a meeting",
};

/** A club's own fields, for making one and for its leader's edit. Uncontrolled inputs, read back by `clubFieldsFrom`. */
export function ClubFields({
  club,
  leading,
}: {
  club?: BookClubCard;
  leading?: NonNullable<BookClubMemberPage["leading"]>;
}) {
  return (
    <>
      <Field id="name" label="Name">
        <input
          id="name"
          name="name"
          required
          maxLength={120}
          defaultValue={club?.name ?? ""}
          className="cap-input py-2 fx-club-new-input"
        />
      </Field>
      <Field id="about" label="About">
        <textarea
          id="about"
          name="about"
          rows={3}
          maxLength={5000}
          defaultValue={club?.about ?? ""}
          aria-describedby="about-help"
          className="cap-input py-2 fx-club-new-input"
        />
        <Help id="about-help">Who it is for and what you like to read.</Help>
      </Field>
      <Field id="visibility" label="Who can find it">
        <NativeSelect
          id="visibility"
          name="visibility"
          defaultValue={club?.visibility ?? "public"}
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
            <Tick key={g.slug} name={`genre-${g.slug}`} on={club?.genres.includes(g.slug)}>
              {g.label}
            </Tick>
          ))}
        </div>
        <Help id="genres-help">Up to three. People find the club by them.</Help>
      </fieldset>
      <Field id="priceKind" label="Dues">
        <NativeSelect
          id="priceKind"
          name="priceKind"
          defaultValue={club?.price?.kind ?? "free"}
          options={[
            { value: "free", label: "Free" },
            { value: "yearly", label: "Each year" },
            { value: "monthly", label: "Each month" },
            { value: "once", label: "Once, on joining" },
          ]}
        />
      </Field>
      <Field id="priceDollars" label="Amount in US dollars">
        <input
          id="priceDollars"
          name="priceDollars"
          inputMode="decimal"
          defaultValue={club?.price ? String(club.price.cents / 100) : ""}
          aria-describedby="price-help"
          className="cap-input py-2 fx-club-new-input"
        />
        <p id="price-help" className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          Left at Free, the amount is ignored. Dues need payouts set up first; you keep{" "}
          {LEADER_SHARE_PERCENT}% after the card fee.
        </p>
      </Field>
      <Tick name="memberApproval" on={club?.memberApproval}>
        Approve each person before they join
      </Tick>
      <Tick name="adultsOnly" on={club?.adultsOnly}>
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
          defaultValue={club?.goalBooks ?? ""}
          aria-describedby="goal-help"
          className="cap-input py-2 fx-club-new-input"
        />
        <Help id="goal-help">Leave it empty for no goal.</Help>
      </Field>
      <Field id="rules" label="Rules">
        <textarea
          id="rules"
          name="rules"
          rows={3}
          maxLength={5000}
          defaultValue={leading?.rules ?? ""}
          aria-describedby="rules-help"
          className="cap-input py-2 fx-club-new-input"
        />
        <Help id="rules-help">Shown before joining. People tick that they agree.</Help>
      </Field>
      <Field id="joinQuestions" label="Questions for people who join">
        <textarea
          id="joinQuestions"
          name="joinQuestions"
          rows={3}
          defaultValue={(leading?.joinQuestions ?? []).join("\n")}
          aria-describedby="questions-help"
          className="cap-input py-2 fx-club-new-input"
        />
        <Help id="questions-help">
          One on each line, up to five. Only the club's leaders see the answers.
        </Help>
      </Field>
      <Field id="welcome" label="Welcome">
        <textarea
          id="welcome"
          name="welcome"
          rows={3}
          maxLength={5000}
          defaultValue={leading?.welcome ?? ""}
          aria-describedby="welcome-help"
          className="cap-input py-2 fx-club-new-input"
        />
        <Help id="welcome-help">Shown once to each new member.</Help>
      </Field>
      <fieldset className="cap-stack" data-gap="2">
        <legend className="block fx-club-new-field">Every member may</legend>
        {CLUB_MEMBER_CAN.map((can) => (
          <Tick key={can} name={`can-${can}`} on={club ? club.memberCan.includes(can) : true}>
            {MAY[can]}
          </Tick>
        ))}
      </fieldset>
    </>
  );
}

/** The form's values. An emptied text box is null, which clears it on a change and is left out on making a club; a free club's price is null too. */
export function clubFieldsFrom(form: FormData) {
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const kind = String(form.get("priceKind") ?? "free");
  const cents = Math.round(Number(form.get("priceDollars")) * 100);
  return {
    price:
      kind === "free" || !Number.isFinite(cents)
        ? null
        : { cents, currency: "usd", kind: kind as ReadPrice["kind"] },
    name: text("name"),
    about: text("about") || null,
    visibility: form.get("visibility") === "private" ? ("private" as const) : ("public" as const),
    memberApproval: form.get("memberApproval") === "on",
    adultsOnly: form.get("adultsOnly") === "on",
    goalBooks: Number(form.get("goalBooks")) || null,
    rules: text("rules") || null,
    welcome: text("welcome") || null,
    joinQuestions: text("joinQuestions")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
    genres: GENRES.filter((g) => form.get(`genre-${g.slug}`) === "on").map((g) => g.slug),
    memberCan: CLUB_MEMBER_CAN.filter((can) => form.get(`can-${can}`) === "on"),
  };
}
