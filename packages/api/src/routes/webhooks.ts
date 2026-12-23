// Payment providers' events: the only writers of "paid", of a seat's payment state and of the Plus tier. No session (they post with
// no cookie), verified by signature or secret, and not rate limited (they retry). An event is applied once: its id is stored in the
// same batch as its changes (core order-events.ts), so a failure stores nothing and the provider's retry starts again.
// A shop sale stores none: Printful refuses a second order with the same external_id (core shop/).
import { safeEqual } from "@dustinedwards/site-runtime/compare";
import { Hono } from "hono";
import { type RevenueCatEvent, handleRevenueCatEvent, orderEvents, shop } from "@foxing/core";
import { errors } from "../error";
import { readWebhook } from "../http";
import type { Env } from "../types";
import { money } from "./billing";

export const webhookRoutes = new Hono<Env>();

webhookRoutes.post("/webhooks/stripe", async (c) => {
  const signature = c.req.header("stripe-signature");
  if (!signature)
    throw errors.validation([
      { path: "stripe-signature", message: "Missing stripe-signature header." },
    ]);
  const payload = await readWebhook(c);
  const m = money(c);
  const event = await m.client.verifyWebhook(payload, signature);
  if (shop.isShopEvent(event)) {
    const settings = shop.shopSettings(c.env);
    // Paid and not sendable: fail, so Stripe keeps the event and sends it again.
    if (!settings) throw errors.serviceUnavailable("The shop is not open.");
    await shop.fulfill(settings.printfulToken, event.object);
    return c.json({ received: true });
  }
  const result = await orderEvents.handleStripeEvent(m, event);
  return c.json({ received: true, ...(result === "duplicate" ? { duplicate: true } : {}) });
});

// RevenueCat sends the Authorization header value set in its dashboard (https://www.revenuecat.com/docs/integrations/webhooks).
webhookRoutes.post("/webhooks/revenuecat", async (c) => {
  const secret = c.env.REVENUECAT_WEBHOOK_SECRET;
  if (!secret) throw errors.serviceUnavailable("In-app purchases are not available yet.");
  if (!(await safeEqual(c.req.header("authorization") ?? "", secret)))
    throw errors.forbidden("Invalid secret.");
  let event: RevenueCatEvent | undefined;
  try {
    event = (JSON.parse(await readWebhook(c)) as { event?: RevenueCatEvent }).event;
  } catch {
    // Not JSON: refused below like any body that is not an event.
  }
  if (!event?.id || !event.type)
    throw errors.validation([{ path: "event", message: "Not a RevenueCat event." }]);
  await handleRevenueCatEvent(c.get("db"), event);
  return c.json({ received: true });
});
