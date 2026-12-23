// Soft Plus paywall: a modal Capsomer dialog that NEVER blocks the reader. Prices come from core's billing config alone, never the Stripe layer.
import { useCheckout } from "@foxing/client";
import { PLUS_PRICING, TRIAL_DAYS } from "@foxing/core/billing/config";
import { useId, useState } from "react";
import { useRouteLoaderData } from "react-router";
import { Dialog, DialogClose } from "capsomer/react/dialog";
import { Link } from "capsomer/react/link";
import { PlanChoice } from "capsomer/react/price-card";
import { PLUS_FEATURES } from "~/lib/features";
import { useLeaving } from "~/components/update-card";
import type { loader as RootLoader } from "~/root";
import planChoiceCss from "capsomer/plan-choice.css?url";
import "~/styles/account.css";

type Plan = "monthly" | "annual";

// Dollars from cents: 7999 shows as $79.99, and a whole amount as $8.
const { monthlyCents: monthly, annualCents: annual } = PLUS_PRICING;
const PLANS: Record<Plan, { label: string; price: string; note: string }> = {
  annual: {
    label: "Annual",
    price: `$${annual / 100}/year`,
    note: `Save $${Math.floor((monthly * 12 - annual) / 100)}`,
  },
  monthly: { label: "Monthly", price: `$${monthly / 100}/month`, note: "" },
};

export function Paywall({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [plan, setPlan] = useState<Plan>("annual");
  const checkout = useCheckout();
  const { leaving, leave } = useLeaving();
  const pending = checkout.pending || leaving;
  const { error } = checkout;
  // The free trial is for a reader who has never subscribed (core startPlusCheckout).
  const trial = !useRouteLoaderData<typeof RootLoader>("root")?.navUser?.hadPlus;
  const titleId = useId();

  async function subscribe() {
    const r = await checkout.run({ plan });
    if (r) leave(r.url);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      size="sm"
      closeButton={false}
      aria-labelledby={titleId}
      className="fx-paywall-card"
    >
      <link rel="stylesheet" href={planChoiceCss} precedence="default" />
      <div className="cap-stack" data-gap="6">
        <div className="cap-stack" data-gap="2">
          <p id={titleId} className="fx-paywall-title">
            <span aria-hidden="true">🦊</span> Foxing Plus
          </p>
          <p className="italic fx-paywall-text">your AI reading companion.</p>
        </div>

        <ul className="cap-stack" data-gap="3">
          {PLUS_FEATURES.map((f) => (
            <li key={f} className="fx-ui fx-paywall-row-2">
              <span aria-hidden="true" className="fx-mark">
                +
              </span>
              {f}
            </li>
          ))}
        </ul>

        <PlanChoice
          name="plan"
          className="fx-paywall-plans"
          hideLegend
          legend="Choose a Foxing Plus plan"
          value={plan}
          onChange={(v) => setPlan(v as Plan)}
          options={(Object.keys(PLANS) as Plan[]).map((key) => ({
            value: key,
            name: PLANS[key].label,
            price: PLANS[key].price,
            note: PLANS[key].note,
          }))}
        />

        <div className="cap-stack" data-gap="4">
          <div className="cap-stack" data-gap="3">
            <button
              type="button"
              onClick={() => void subscribe()}
              disabled={pending}
              className="cap-btn fx-full"
              data-variant="primary"
              data-size="lg"
            >
              {pending
                ? "Starting..."
                : trial
                  ? `Start free ${TRIAL_DAYS}-day trial`
                  : "Subscribe to Plus"}
            </button>
            <p className="cap-text fx-ui-small fx-paywall-text-2" data-align="center">
              {trial ? "No charge until the trial ends. " : ""}Cancel anytime. Sales tax is added
              where it applies.
            </p>
          </div>

          {error ? (
            <p className="cap-text fx-paywall-text-3" data-align="center" role="alert">
              {error}
            </p>
          ) : null}

          <p className="cap-text fx-ui-small fx-paywall-text-2" data-align="center">
            <Link to="/privacy" className="fx-paywall-link">
              Privacy
            </Link>
            <span aria-hidden="true"> · </span>
            <Link to="/terms" className="fx-paywall-link">
              Terms
            </Link>
          </p>
        </div>
      </div>
      {/* Last in the order, as Capsomer's Close is, so opening focuses the chosen plan. */}
      <DialogClose label="Dismiss" className="fx-paywall-btn" />
    </Dialog>
  );
}
