import type { BookClubCard, CreateBookClubInput } from "@foxing/types";
import { NativeSelect } from "capsomer/react/select-native";
import { Field } from "../reads/read-fields";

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
      <Field id="about" label="About" help="Who it is for and what you like to read.">
        <textarea
          id="about"
          name="about"
          rows={3}
          maxLength={5000}
          defaultValue={club?.about ?? ""}
          aria-describedby="about-help"
          className="cap-input py-2 fx-club-new-input"
        />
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

export function clubFieldsFrom(form: FormData): Required<Omit<CreateBookClubInput, "coverUrl">> {
  return {
    name: String(form.get("name") ?? "").trim(),
    about: String(form.get("about") ?? "").trim(),
    visibility: form.get("visibility") === "private" ? "private" : "public",
    memberApproval: form.get("memberApproval") === "on",
  };
}
