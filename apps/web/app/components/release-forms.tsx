// The rest of a writer's book: its details, the right to share it, and taking it away.
import { useDeleteRelease, useUpdateRelease } from "@foxing/client";
import type { ReleasePage, RightsBasis } from "@foxing/types";
import { useHydrated } from "capsomer/react/hooks";
import { Time } from "capsomer/react/time";
import { useState } from "react";
import { useNavigate } from "react-router";
import { AiAllowed, DetailsFields, RightsFields, submitted } from "~/components/release-fields";
import { RemoveButton } from "~/components/remove-button";
import { Swap } from "~/components/swap";
import { FormError } from "~/components/ui";
import { RIGHTS_BASIS_LABELS } from "~/lib/release-rights";

/** What readers keep of a withdrawn book, as the daily clean-up has it (core's sweepWithdrawnReleases). */
export const KEPT =
  "Readers with a seat in a read of it keep the chapters opened to them, buyers keep the book, and everyone keeps their notes.";

export function DetailsForm({ release }: { release: ReleasePage }) {
  const hydrated = useHydrated();
  const { run, pending, error } = useUpdateRelease();
  const [saved, setSaved] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    const { text, ticked } = submitted(e);
    setSaved(false);
    const r = await run({
      id: release.book.id,
      title: text("title"),
      author: text("author"),
      description: text("description"),
      aiAllowed: ticked("aiAllowed"),
    });
    setSaved(!!r);
  }

  return (
    <section className="cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="2">
        Details
      </h2>
      <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="4">
        <DetailsFields
          title={release.book.title}
          author={release.book.author}
          description={release.description ?? ""}
        />
        <AiAllowed checked={release.aiAllowed} />
        <FormError error={error} />
        <div className="cap-cluster" data-gap="3">
          <button type="submit" disabled={pending || !hydrated} className="cap-btn">
            {pending ? "Saving..." : "Save"}
          </button>
          {saved ? (
            <span className="cap-text" data-size="small" data-face="ui" role="status">
              Saved.
            </span>
          ) : null}
        </div>
      </form>
    </section>
  );
}

export function RightsForm({ release }: { release: ReleasePage }) {
  const hydrated = useHydrated();
  const { run, pending, error } = useUpdateRelease();
  const [editing, setEditing] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    const { text } = submitted(e);
    const r = await run({
      id: release.book.id,
      rights: { basis: text("basis") as RightsBasis, statement: text("statement") },
    });
    if (r) setEditing(false);
  }

  return (
    <section className="cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="2">
        Your right to share it
      </h2>
      <Swap step={editing}>
        {editing ? (
          <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="3">
            <fieldset className="cap-stack" data-gap="3">
              <legend className="cap-sr-only">Your right to share it</legend>
              <RightsFields basis={release.rights.basis} statement={release.rights.statement} />
            </fieldset>
            <FormError error={error} />
            <div className="cap-cluster" data-gap="3">
              <button type="submit" disabled={pending || !hydrated} className="cap-btn">
                {pending ? "Saving..." : "Save"}
              </button>
              <button type="button" className="cap-btn" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <>
            <p className="cap-text" data-face="ui">
              {RIGHTS_BASIS_LABELS[release.rights.basis]}
            </p>
            <p className="fx-club-detail-text">{release.rights.statement}</p>
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              Stated <Time at={release.rights.statedAt} format="date" />
            </p>
            <div>
              <button type="button" className="cap-btn" onClick={() => setEditing(true)}>
                Change
              </button>
            </div>
          </>
        )}
      </Swap>
    </section>
  );
}

export function RemoveBook({ release }: { release: ReleasePage }) {
  const navigate = useNavigate();
  const { run, pending, error } = useDeleteRelease();

  async function remove() {
    const r = await run({ id: release.book.id });
    if (r && !r.withdrawn) void navigate("/write");
    return r;
  }

  return (
    <section className="cap-stack" data-gap="3">
      <h2 className="cap-title" data-size="2">
        Remove this book
      </h2>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        A book readers already have is withdrawn, not deleted: it takes no new readers. {KEPT}{" "}
        Otherwise it is deleted with its chapters.
      </p>
      <FormError error={error} />
      <div>
        <RemoveButton
          title={`Remove ${release.book.title}?`}
          className="cap-btn"
          disabled={pending}
          remove={remove}
        />
      </div>
    </section>
  );
}
