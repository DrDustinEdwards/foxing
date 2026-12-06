// The SINGLE writer of profiles.subscription_tier. Signature-verified (no session; Stripe posts with no cookie), idempotent (every event id
// recorded once) and emits nothing to the feed (billing is private). Deliberately NOT rate-limited (Stripe retries).
import { logEvent } from "@dustinedwards/site-runtime/log";
import { Hono } from "hono";
import {
  type BillingClient,
  type BillingIntent,
  billing,
  billingRepo,
  profilesRepo,
} from "@foxing/core";
import type { Db } from "@foxing/core";
import { errors } from "../error";
import { readBody, WEBHOOK_BODY_MAX_BYTES } from "../http";
import type { Env } from "../types";

export const stripeWebhookRoutes = new Hono<Env>();

function fromUnixSeconds(unixSeconds: number | null): Date | null {
  return unixSeconds ? new Date(unixSeconds * 1000) : null;
}

async function applyIntent(db: Db, client: BillingClient, intent: BillingIntent): Promise<void> {
  switch (intent.op) {
    case "link": {
      // A reader keeps the customer they already have: a second checkout that completed anyway must not take over the
      // billing record while the first subscription keeps charging. Logged for a person to cancel the extra one.
      if (!(await profilesRepo.setStripeCustomerId(db, intent.userId, intent.customerId))) {
        logEvent(
          "billing_second_customer",
          { userId: intent.userId, customerId: intent.customerId },
          { level: "error" },
        );
        return;
      }
      if (intent.subscriptionId) {
        const sub = await client.getSubscription(intent.subscriptionId);
        await profilesRepo.setSubscriptionState(db, intent.userId, {
          tier: billing.tierForStatus(sub.status),
          status: sub.status,
          periodEnd: fromUnixSeconds(sub.currentPeriodEnd),
        });
      }
      return;
    }
    case "sync": {
      const profile = await profilesRepo.getProfileByStripeCustomerId(db, intent.customerId);
      // Not linked yet (subscription event raced ahead of checkout.completed); the link
      // event will set the correct state. Skip rather than guess.
      if (!profile) return;
      // Stripe does not guarantee event order, so apply the customer's current subscription;
      // the event only says that something changed (https://docs.stripe.com/webhooks).
      const live = await client.getCurrentSubscription(intent.customerId);
      const status = live?.status ?? "canceled";
      await profilesRepo.setSubscriptionState(db, profile.id, {
        tier: billing.tierForStatus(status),
        status,
        periodEnd: fromUnixSeconds(live?.currentPeriodEnd ?? null),
      });
      return;
    }
    case "status": {
      const profile = await profilesRepo.getProfileByStripeCustomerId(db, intent.customerId);
      if (!profile) return;
      await profilesRepo.setSubscriptionStatus(db, profile.id, intent.status);
      return;
    }
    case "ignore":
      return;
  }
}

stripeWebhookRoutes.post("/webhooks/stripe", async (c) => {
  const signature = c.req.header("stripe-signature");
  if (!signature)
    throw errors.validation([
      { path: "stripe-signature", message: "Missing stripe-signature header." },
    ]);

  const payload = await readBody(c, WEBHOOK_BODY_MAX_BYTES, true);
  const { client } = c.get("billing");
  const db = c.get("db");

  let event: Awaited<ReturnType<BillingClient["verifyWebhook"]>>;
  try {
    event = await client.verifyWebhook(payload, signature);
  } catch (err) {
    if (err instanceof billing.BillingNotConfiguredError) {
      throw errors.serviceUnavailable("Billing is not available yet.");
    }
    throw errors.forbidden("Invalid signature.");
  }

  const fresh = await billingRepo.recordEventOnce(db, event.id, event.type);
  if (!fresh) return c.json({ received: true, duplicate: true });

  try {
    await applyIntent(db, client, billing.interpretStripeEvent(event));
  } catch (err) {
    // Without this the retry would be a duplicate and the tier would never change
    // The thrown error is the 500 Stripe retries on.
    await billingRepo.forgetEvent(db, event.id);
    throw err;
  }
  return c.json({ received: true });
});
