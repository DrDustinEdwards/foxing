import { useRotateInviteCode } from "@foxing/client";
import { useInvite } from "@foxing/client/book-clubs";
import { useHydrated } from "capsomer/react/hooks";
import { useState } from "react";
import { FormError } from "../ui";

/**
 * The ways in, for a read or a book club: the link (copied by anyone leading, replaced by the leader alone), the same link in an
 * email or as a code picture to scan, and an invitation by username.
 */
export function JoinLink({
  readId,
  name,
  code,
  isLeader,
}: {
  readId: string;
  /** The read's or the club's name, for the email and the picture's label. */
  name: string;
  code: string;
  isLeader: boolean;
}) {
  const rotate = useRotateInviteCode();
  const hydrated = useHydrated();
  const [copied, setCopied] = useState<boolean | null>(null);
  const link = `${hydrated ? window.location.origin : "https://foxing.app"}/join/${code}`;
  const invite = useInvite();
  const [sent, setSent] = useState<{ invited: string[]; skipped: string[] } | null>(null);
  // The picture is the link as a QR code, drawn here: the drawing code loads only when it is asked for.
  const [grid, setGrid] = useState<boolean[][] | null>(null);
  async function showCode() {
    if (grid) return setGrid(null);
    const { encode } = await import("uqr");
    setGrid(encode(link, { border: 0 }).data);
  }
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
      <div className="cap-cluster" data-gap="3" data-align="center">
        <a
          className="cap-btn"
          data-size="sm"
          href={`mailto:?subject=${encodeURIComponent(`Join ${name} on Foxing`)}&body=${encodeURIComponent(`Join ${name} on Foxing:\n${link}`)}`}
        >
          Email the link
        </a>
        <button type="button" className="cap-btn" data-size="sm" onClick={() => void showCode()}>
          {grid ? "Hide the code picture" : "Show a code picture to scan"}
        </button>
      </div>
      {grid ? (
        <svg
          role="img"
          aria-label={`A code picture that opens the join link for ${name}`}
          viewBox={`0 0 ${grid.length + 8} ${grid.length + 8}`}
          width="192"
          height="192"
          shapeRendering="crispEdges"
        >
          <rect width="100%" height="100%" fill="#fff" />
          <path
            fill="#000"
            d={grid
              .flatMap((row, y) => row.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : "")))
              .join("")}
          />
        </svg>
      ) : null}
      <form
        className="cap-stack"
        data-gap="3"
        data-align="start"
        onSubmit={(e) => {
          e.preventDefault();
          const box = e.currentTarget.elements.namedItem("usernames") as HTMLInputElement;
          const usernames = box.value.split(/[\s,]+/).filter(Boolean);
          if (usernames.length === 0) return;
          void invite.run({ readId, usernames }).then((done) => {
            if (!done) return;
            setSent(done);
            box.value = "";
          });
        }}
      >
        <label className="cap-stack" data-gap="2">
          <span className="group-label">Invite by username</span>
          <input
            name="usernames"
            placeholder="ann, bob"
            autoCapitalize="none"
            className="cap-input py-2 fx-club-new-input"
          />
        </label>
        <button type="submit" className="cap-btn" data-size="sm" disabled={invite.pending}>
          {invite.pending ? "Inviting..." : "Invite"}
        </button>
        {sent ? (
          <p className="cap-text" data-size="small" data-face="ui" role="status">
            {sent.invited.length > 0 ? `Invited ${sent.invited.join(", ")}. ` : ""}
            {sent.skipped.length > 0 ? `Could not invite ${sent.skipped.join(", ")}.` : ""}
          </p>
        ) : null}
        <FormError error={invite.error} />
      </form>
    </section>
  );
}
