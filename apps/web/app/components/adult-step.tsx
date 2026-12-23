// "I am 18 or older", asked before a step that takes money or is for adults.
import { useConfirmAdult } from "@foxing/client";
import { FormError } from "~/components/ui";

export const TO_PAY = "Paying needs you to be 18 or older.";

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
        I am 18 or older
      </button>
      <FormError error={confirmAdult.error} />
    </div>
  );
}
