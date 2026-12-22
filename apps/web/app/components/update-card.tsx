import { useBillingPortal } from "@foxing/client";
import { useState } from "react";
import { FormError } from "~/components/ui";

/** Where a payment failed: says so, and sends the reader to Stripe to save a new card. Settings pays what is owed on the way back. */
export function UpdateCard({ what }: { what: string }) {
  const portal = useBillingPortal();
  const [leaving, setLeaving] = useState(false);

  async function open() {
    const r = await portal.run({ card: true });
    if (r) {
      setLeaving(true);
      window.location.assign(r.url);
    }
  }

  return (
    <div className="cap-stack" data-gap="2" role="status">
      <p className="cap-text" data-tone="crit">
        Your last payment for {what} did not go through.
      </p>
      <button
        type="button"
        onClick={() => void open()}
        disabled={portal.pending || leaving}
        className="cap-btn self-start"
        data-variant="primary"
      >
        Update card
      </button>
      <FormError error={portal.error} />
    </div>
  );
}
