import { useConfirmAdult } from "@foxing/client";
import { useSetMessagesOn } from "@foxing/client/messages";
import { Link } from "capsomer/react/link";
import { FormError } from "~/components/ui";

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
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        Messages are on.{" "}
        <button
          type="button"
          className="fx-club-sections-btn"
          disabled={pending}
          onClick={() => set.fire({ on: false })}
        >
          Turn them off
        </button>
        <FormError error={set.error} />
      </p>
    );
  return (
    <form onSubmit={(e) => void turnOn(e)} className="cap-card cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="3">
        Messages are off
      </h2>
      <p className="cap-text">
        A message is between you and one other reader who is 18 or older and shares a club or a read
        with you. Your first message to someone is a request they can accept or decline. Words only.
      </p>
      <p className="cap-text">
        When you turn messages on, you agree that Foxing's automated check reads each message you
        send before it is delivered. The check uses an AI model from Anthropic, and it holds a
        doubtful message for a person at Foxing to look at. Nobody at Foxing reads a message unless
        the check holds it or the reader it was sent to reports it. Messages are not end-to-end
        encrypted. <Link to="/privacy">Privacy</Link>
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
