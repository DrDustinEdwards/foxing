import { LEADER_SHARE_PERCENT } from "@foxing/core/billing/config";
import type { BookClubCard, CreateBookClubInput, ReadPrice } from "@foxing/types";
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

/** A club's own fields, for making one and for its leader's edit. Uncontrolled inputs, read back by `clubFieldsFrom`. */
export function ClubFields({ club }: { club?: BookClubCard }) {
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
        <p id="about-help" className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          Who it is for and what you like to read.
        </p>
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
      <label
        className="cap-text cap-cluster"
        data-size="small"
        data-tone="muted"
        data-face="ui"
        data-gap="3"
      >
        <input
          type="checkbox"
          name="memberApproval"
          defaultChecked={club?.memberApproval}
          className="fx-club-new-input-2"
        />
        Approve each person before they join
      </label>
    </>
  );
}

/** `price` is null for a free club: making one leaves it out, and the leader's edit sends it to clear the dues. */
export function clubFieldsFrom(
  form: FormData,
): Required<Omit<CreateBookClubInput, "coverUrl" | "price">> & { price: ReadPrice | null } {
  const kind = String(form.get("priceKind") ?? "free");
  const cents = Math.round(Number(form.get("priceDollars")) * 100);
  return {
    price:
      kind === "free" || !Number.isFinite(cents)
        ? null
        : { cents, currency: "usd", kind: kind as ReadPrice["kind"] },
    name: String(form.get("name") ?? "").trim(),
    about: String(form.get("about") ?? "").trim(),
    visibility: form.get("visibility") === "private" ? "private" : "public",
    memberApproval: form.get("memberApproval") === "on",
  };
}
