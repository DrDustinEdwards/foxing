import { useConfirmAdult } from "@foxing/client";
import { MESSAGES_OFF_WORDS, useSetMessagesOn } from "@foxing/client/messages";
import { Link } from "capsomer/react/link";
import { FormError } from "~/components/ui";
import "~/styles/clubs.css";

/** The switch. Turning messages on is also the reader's yes to the automated check, so the words beside it say what that is. */
export function MessagesSwitch({ on, adult }: { on: boolean; adult: boolean }) {
  const set = useSetMessagesOn();
  const confirmAdult = useConfirmAdult();
  const pending = set.pending || confirmAdult.pending;

  async function turnOn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!adult && !(await confirmAdult.run())) return;
    await set.run({ on: true });
  }

  if (on)
    return (
      <>
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          Messages are on.{" "}
          <button
            type="button"
            className="fx-small-dim fx-club-sections-btn"
            disabled={pending}
            onClick={() => set.fire({ on: false })}
          >
            Turn them off
          </button>
        </p>
        <FormError error={set.error} />
      </>
    );
  return (
    <form onSubmit={(e) => void turnOn(e)} className="cap-card cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="3">
        Messages are off
      </h2>
      <p className="cap-text">{MESSAGES_OFF_WORDS[0]}</p>
      <p className="cap-text">
        {MESSAGES_OFF_WORDS[1]} <Link to="/privacy">Privacy</Link>
      </p>
      {adult ? null : (
        <label className="cap-cluster" data-gap="3">
          <input type="checkbox" name="adult" required />
          <span className="cap-text" data-face="ui">
            I am 18 or older
          </span>
        </label>
      )}
      <div>
        <button type="submit" className="cap-btn" data-variant="primary" disabled={pending}>
          Turn messages on
        </button>
      </div>
      <FormError error={confirmAdult.error ?? set.error} />
    </form>
  );
}
