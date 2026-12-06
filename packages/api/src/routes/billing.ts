// Checkout and portal are user-initiated; neither writes the tier, only the Stripe webhook does. An unconfigured Stripe throws
// BillingNotConfiguredError, surfaced as a 503.
import { Hono } from "hono";
import { billing, billingCheckoutInput, profilesRepo } from "@foxing/core";
import { errors } from "../error";
import { parseJson, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

export const billingRoutes = new Hono<Env>();

function unavailableIfUnconfigured(err: unknown): never {
  if (err instanceof billing.BillingNotConfiguredError) {
    throw errors.serviceUnavailable("Billing is not available yet.");
  }
  throw err;
}

billingRoutes.post("/billing/checkout", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const profile = c.get("profile");
  const input = await parseJson(c, billingCheckoutInput);
  const { client, prices } = c.get("billing");
  const origin = new URL(c.req.url).origin;
  // A second checkout would start a second subscription on the same customer.
  if (
    profile?.subscriptionTier === "plus" ||
    ["active", "trialing", "past_due"].includes(profile?.subscriptionStatus ?? "")
  )
    throw errors.conflict("You already have a subscription. Manage it from the billing portal.");

  // One open checkout per reader. Tier and customer id are written later by the webhook, so those checks alone let a second
  // click open a second subscription (and a second trial) before the first one links.
  const startedAt = Date.now();
  if (!(await profilesRepo.claimCheckout(c.get("db"), session.id, startedAt)))
    throw errors.conflict("A checkout is already open. Finish it, or try again in half an hour.");

  try {
    const { url } = await client.createCheckoutSession({
      priceId: billing.priceIdForPlan(input.plan, prices),
      customerEmail: session.email,
      clientReferenceId: session.id,
      existingCustomerId: profile?.stripeCustomerId ?? null,
      trial: !profile?.stripeCustomerId,
      successUrl: `${origin}/settings?billing=success`,
      cancelUrl: `${origin}/settings?billing=canceled`,
      idempotencyKey: `checkout:${session.id}:${startedAt}`,
      expiresAt: Math.floor((startedAt + profilesRepo.CHECKOUT_WINDOW_MS) / 1000),
    });
    return c.json({ url });
  } catch (err) {
    await profilesRepo.releaseCheckout(c.get("db"), session.id);
    unavailableIfUnconfigured(err);
  }
});

billingRoutes.post("/billing/portal", rateLimit("write"), async (c) => {
  requireSession(c);
  const profile = c.get("profile");
  const { client } = c.get("billing");
  if (!profile?.stripeCustomerId) {
    throw errors.conflict("No billing account yet. Start a subscription first.");
  }
  const origin = new URL(c.req.url).origin;

  try {
    const { url } = await client.createPortalSession({
      customerId: profile.stripeCustomerId,
      returnUrl: `${origin}/settings`,
    });
    return c.json({ url });
  } catch (err) {
    unavailableIfUnconfigured(err);
  }
});
