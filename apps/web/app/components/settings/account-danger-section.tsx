import { useAccountClubs, useDeleteAccount } from "@foxing/client";
import { endsWithAccount } from "@foxing/client/read-words";
import type { ClubHandover } from "@foxing/types";
import { useState } from "react";
import { ButtonLink } from "capsomer/react/link";
import { NativeSelect } from "capsomer/react/select-native";
import { inputClass } from "./settings-card";
import { signOutToHome } from "~/lib/auth-client";
import { Field } from "~/components/form-fields";
import { FormError } from "~/components/ui";
import { signInHref } from "@dustinedwards/site-runtime/sign-in-path";
import "~/styles/account.css";

const CONFIRM_PHRASE = "delete my account";
const DELETE_CLUB = "";

function ClubHandoverFields({
  clubs,
  choice,
  onChoose,
}: {
  clubs: ClubHandover[];
  choice: Record<string, string>;
  onChoose: (clubId: string, userId: string) => void;
}) {
  if (clubs.length === 0) return null;
  return (
    <fieldset className="fx-account-sections-form">
      <legend className="cap-text" data-size="small" data-tone="muted" data-face="ui">
        You lead {clubs.length === 1 ? "one club or read" : `${clubs.length} clubs and reads`}.
        {clubs.some((c) => c.candidates.length > 0)
          ? ` Choose who takes ${clubs.length === 1 ? "it" : "each one"} over, so its members keep their discussions.`
          : ""}
      </legend>
      {clubs.map((club) => {
        const picked = choice[club.clubId] ?? club.suggested ?? DELETE_CLUB;
        const ends = endsWithAccount(club, picked);
        return (
          // The name is text, since a club with nobody to take it has no control to label.
          <div key={club.clubId} className="cap-stack fx-ui" data-gap="2">
            <span className="cap-text" data-tone="ink" data-weight="strong">
              {club.name}
            </span>
            {club.candidates.length > 0 ? (
              <NativeSelect
                data-fill="ground"
                aria-label={`Who takes over ${club.name}`}
                aria-describedby={ends ? `ends-${club.clubId}` : undefined}
                value={picked}
                onChange={(e) => onChoose(club.clubId, e.target.value)}
                options={[
                  ...club.candidates.map((m) => ({
                    value: m.userId,
                    label: m.role === "moderator" ? `${m.name} (moderator)` : m.name,
                  })),
                  { value: DELETE_CLUB, label: "Nobody: delete the club and all its posts" },
                ]}
              />
            ) : null}
            {ends ? (
              <span
                id={`ends-${club.clubId}`}
                className="cap-text"
                data-size="small"
                data-tone="muted"
                data-face="ui"
              >
                {ends}
              </span>
            ) : null}
          </div>
        );
      })}
    </fieldset>
  );
}

export function DangerSection({ fresh }: { fresh: boolean }) {
  const [confirm, setConfirm] = useState("");
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [leaving, setLeaving] = useState(false);
  const owned = useAccountClubs();
  const clubs = owned.data ?? null;
  const del = useDeleteAccount();
  const pending = del.pending || leaving;
  const error =
    del.error ??
    (owned.isError ? "Could not load your clubs. Reload the page before deleting." : null);

  async function remove() {
    const successors: Record<string, string | null> = {};
    for (const club of clubs ?? []) {
      if (club.candidates.length === 0) continue;
      const picked = choice[club.clubId] ?? club.suggested ?? DELETE_CLUB;
      successors[club.clubId] = picked === DELETE_CLUB ? null : picked;
    }
    if (!(await del.run({ successors }))) return;
    setLeaving(true);
    // The account is gone either way.
    await signOutToHome().catch(() => window.location.assign("/"));
  }

  if (!fresh)
    return (
      <section className="cap-stack fx-account-sections-card">
        <h2 className="fx-account-sections-title">Delete account</h2>
        <p className="fx-ui-muted">
          This permanently removes your account and all of your data. To keep someone else from
          doing it on a device you left signed in, sign in again first.
        </p>
        <ButtonLink to={signInHref("/settings")}>Sign in again</ButtonLink>
      </section>
    );

  return (
    <section className="cap-stack fx-account-sections-card">
      <h2 className="fx-account-sections-title">Delete account</h2>
      <p className="fx-ui-muted">
        This permanently removes your account and all of your data. It cannot be undone.
      </p>
      <ClubHandoverFields
        clubs={clubs ?? []}
        choice={choice}
        onChoose={(clubId, userId) => setChoice((c) => ({ ...c, [clubId]: userId }))}
      />
      <Field id="delete-confirm" label={`Type ${CONFIRM_PHRASE} to confirm`}>
        <input
          id="delete-confirm"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoCapitalize="none"
          autoComplete="off"
          className={inputClass}
        />
      </Field>
      <div className="cap-stack" data-gap="4">
        <button
          type="button"
          onClick={() => void remove()}
          disabled={pending || clubs === null || confirm.trim().toLowerCase() !== CONFIRM_PHRASE}
          className="cap-btn"
          data-variant="danger"
        >
          {pending ? "Deleting..." : "Delete my account"}
        </button>
        <FormError error={error} />
      </div>
    </section>
  );
}
