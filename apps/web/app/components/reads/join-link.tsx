import { useRotateInviteCode } from "@foxing/client";
import { useHydrated } from "capsomer/react/hooks";
import { useState } from "react";
import { FormError } from "../ui";

/** The link that lets a person in, for a read or a book club: copied by anyone leading, replaced by the leader alone. */
export function JoinLink({
  readId,
  code,
  isLeader,
}: {
  readId: string;
  code: string;
  isLeader: boolean;
}) {
  const rotate = useRotateInviteCode();
  const hydrated = useHydrated();
  const [copied, setCopied] = useState<boolean | null>(null);
  const link = `${hydrated ? window.location.origin : "https://foxing.app"}/join/${code}`;
  return (
    <section className="cap-stack" data-gap="3">
      <h2 className="cap-title" data-size="4">
        Join link
      </h2>
      <p className="cap-text" data-size="small" data-face="ui">
        {link}
      </p>
      <div className="cap-cluster" data-gap="3" data-align="center">
        <button
          type="button"
          className="cap-btn"
          disabled={!hydrated}
          onClick={() =>
            void navigator.clipboard.writeText(link).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          {copied ? "Copied" : "Copy"}
        </button>
        {isLeader ? (
          <button
            type="button"
            className="cap-btn"
            data-variant="quiet"
            disabled={rotate.pending}
            onClick={() => {
              setCopied(null);
              rotate.fire({ readId });
            }}
          >
            Make a new link
          </button>
        ) : null}
      </div>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui" role="status">
        {copied === false
          ? "Your browser did not allow the copy: select the link and copy it."
          : isLeader
            ? "A new link stops the old one working."
            : ""}
      </p>
      <FormError error={rotate.error} />
    </section>
  );
}
