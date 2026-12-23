// "I am 18 or over", asked before a step that takes money or is for adults.
import { useConfirmAdult } from "@foxing/client";
import { FormError } from "~/components/ui";

export function AdultStep({ why, onConfirmed }: { why?: string; onConfirmed?: () => void }) {
  const confirmAdult = useConfirmAdult();
  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      {why ? <p className="cap-text">{why}</p> : null}
      <button
        type="button"
        className="cap-btn"
        disabled={confirmAdult.pending}
        onClick={() => void confirmAdult.run().then((done) => done && onConfirmed?.())}
      >
        I am 18 or over
      </button>
      <FormError error={confirmAdult.error} />
    </div>
  );
}
