import { useBillingPortal } from "@foxing/client";
import { useEffect, useState } from "react";
import { FormError } from "~/components/ui";

/** Going to another site's page: `leaving` keeps the button off until then, and ends if the reader comes back to this page. */
export function useLeaving() {
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const back = () => setLeaving(false);
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);
  const leave = (url: string) => {
    setLeaving(true);
    window.location.assign(url);
  };
  return { leaving, leave };
}

/** Leaves for Stripe's billing pages. `card` opens the one step that saves a new card. */
export function usePortal() {
  const portal = useBillingPortal();
  const { leaving, leave } = useLeaving();
  async function open(card = false) {
    const r = await portal.run({ card });
    if (r) leave(r.url);
  }
  return { open, pending: portal.pending || leaving, error: portal.error };
}

/** Where a payment failed: says so, and sends the reader to Stripe to save a new card. Settings pays what is owed on the way back. */
export function UpdateCard({ what }: { what: string }) {
  const portal = usePortal();
  return (
    <div className="cap-stack" data-gap="2" role="status">
      <p className="cap-text" data-tone="crit">
        Your last payment for {what} did not go through.
      </p>
      <button
        type="button"
        onClick={() => void portal.open(true)}
        disabled={portal.pending}
        className="cap-btn self-start"
        data-variant="primary"
      >
        Update card
      </button>
      <FormError error={portal.error} />
    </div>
  );
}
