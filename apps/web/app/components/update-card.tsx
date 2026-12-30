import { useBillingPortal } from "@foxing/client";
import { useEffect, useState } from "react";
import { FormError } from "~/components/ui";

/** Going to another site's page: `leaving` keeps the button off until then, and ends if the reader comes back to this page. */
function useLeaving() {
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

/**
 * A write that answers with a checkout's address, and the leaving for it: `pending` stays on from the press until this page
 * is gone, so one press starts one checkout.
 */
export function useCheckoutLeave<I>(checkout: {
  run: (input: I) => Promise<{ url: string } | undefined>;
  pending: boolean;
  error: string | null;
}) {
  const { leaving, leave } = useLeaving();
  async function run(input: I) {
    const made = await checkout.run(input);
    if (made) leave(made.url);
  }
  return { run, pending: checkout.pending || leaving, error: checkout.error };
}

/** Leaves for Stripe's billing pages. `card` opens the one step that saves a new card. */
export function usePortal() {
  const portal = useCheckoutLeave(useBillingPortal());
  return { ...portal, open: (card = false) => portal.run({ card }) };
}

/** Where a payment failed: says so, and sends the reader to Stripe to save a new card. Settings offers to pay what is owed on the way back. */
export function UpdateCard({ what }: { what: string }) {
  const portal = usePortal();
  return (
    <div className="cap-stack" data-gap="2">
      <p className="cap-text" data-tone="crit" role="status">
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
