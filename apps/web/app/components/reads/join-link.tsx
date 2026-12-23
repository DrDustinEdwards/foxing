import { useRotateInviteCode } from "@foxing/client";
import { useInviteBox } from "@foxing/client/book-clubs";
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
  level = 2,
}: {
  readId: string;
  /** The read's or the club's name, for the email and the picture's label. */
  name: string;
  code: string;
  isLeader: boolean;
  /** Its heading's level where it sits. */
  level?: 2 | 3;
}) {
  const Title = `h${level}` as const;
  const rotate = useRotateInviteCode();
  const hydrated = useHydrated();
  const [said, setSaid] = useState<string | null>(null);
  const link = `${hydrated ? window.location.origin : "https://foxing.app"}/join/${code}`;
  const invite = useInviteBox(readId);
  // The picture is the link as a QR code, drawn here: the drawing code loads only when it is asked for.
  const [drawn, setDrawn] = useState<{ link: string; size: number; path: string } | null>(null);
  // A picture of an old link opens nothing, so it goes when the link changes.
  const picture = drawn?.link === link ? drawn : null;
  async function showCode() {
    if (picture) return setDrawn(null);
    const code = await import("@foxing/client/code-picture").catch(() => null);
    if (code) setDrawn({ link, ...code.codePicture(link) });
    else setSaid("The picture did not load. Check your connection and try again.");
  }
  return (
    <section className="cap-stack" data-gap="3">
      <Title className="cap-title" data-size="4">
        Join link
      </Title>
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
              () => setSaid("Copied."),
              () => setSaid("Your browser did not allow the copy: select the link and copy it."),
            )
          }
        >
          Copy
        </button>
        {isLeader ? (
          <button
            type="button"
            className="cap-btn"
            data-variant="quiet"
            disabled={rotate.pending}
            onClick={() => {
              setSaid(null);
              rotate.fire({ readId });
            }}
          >
            Make a new link
          </button>
        ) : null}
      </div>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui" role="status">
        {said ?? (isLeader ? "A new link stops the old one working." : "")}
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
          {picture ? "Hide the code picture" : "Show a code picture to scan"}
        </button>
      </div>
      {picture ? (
        <svg
          role="img"
          aria-label={`A code picture that opens the join link for ${name}`}
          viewBox={`0 0 ${picture.size} ${picture.size}`}
          width="192"
          height="192"
          shapeRendering="crispEdges"
        >
          <rect width="100%" height="100%" fill="#fff" />
          <path fill="#000" d={picture.path} />
        </svg>
      ) : null}
      <form
        className="cap-stack"
        data-gap="3"
        data-align="start"
        onSubmit={(e) => {
          e.preventDefault();
          void invite.send();
        }}
      >
        <label className="cap-stack" data-gap="2">
          <span className="group-label">Invite by username</span>
          <input
            value={invite.text}
            onChange={(e) => invite.setText(e.target.value)}
            placeholder="ann, bob"
            autoCapitalize="none"
            className="cap-input py-2 fx-full"
          />
        </label>
        <button type="submit" className="cap-btn" data-size="sm" disabled={invite.disabled}>
          {invite.label}
        </button>
        {invite.said ? (
          <p className="cap-text" data-size="small" data-face="ui" role="status">
            {invite.said}
          </p>
        ) : null}
        <FormError error={invite.error} />
      </form>
    </section>
  );
}
