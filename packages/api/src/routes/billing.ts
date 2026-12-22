// Buying and stopping: Plus, a seat in a read, a class's seats. These routes open an order and send the buyer to Stripe; only
// Stripe's events (webhooks-stripe.ts) say an order is paid. An unconfigured Stripe answers 503.
import { Hono } from "hono";
import { isAdminEmail } from "@dustinedwards/site-runtime/access";
import {
  ageSignalInput,
  billingCheckoutInput,
  ordersDomain,
  seatCheckoutInput,
} from "@foxing/core";
import type { Context } from "hono";
import { errors } from "../error";
import { parseJson, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

export const billingRoutes = new Hono<Env>();

export const money = (c: Context<Env>) => ({ db: c.get("db"), client: c.get("billing").client });
export const origin = (c: Context<Env>) => new URL(c.req.url).origin;
const buyer = (c: Context<Env>) => {
  const session = requireSession(c);
  return { userId: session.id, email: session.email };
};

billingRoutes.post("/billing/checkout", rateLimit("write"), async (c) => {
  const who = buyer(c);
  const { plan } = await parseJson(c, billingCheckoutInput);
  return c.json(
    await ordersDomain.startPlusCheckout(money(c), who, plan, c.get("billing").prices, origin(c)),
  );
});

billingRoutes.post("/billing/portal", rateLimit("write"), async (c) => {
  requireSession(c);
  const customerId = c.get("profile")?.stripeCustomerId;
  if (!customerId) throw errors.conflict("No billing account yet. Start a subscription first.");
  return c.json(
    await c
      .get("billing")
      .client.createPortalSession({ customerId, returnUrl: `${origin(c)}/settings` }),
  );
});

billingRoutes.post("/me/adult", rateLimit("write"), async (c) => {
  const adultConfirmedAt = await ordersDomain.confirmAdult(c.get("db"), requireSession(c).id);
  return c.json({ adultConfirmedAt });
});

billingRoutes.post("/me/age-signal", rateLimit("write"), async (c) => {
  const signal = await parseJson(c, ageSignalInput);
  await ordersDomain.sendAgeSignal(c.get("db"), requireSession(c).id, signal);
  return c.json({ ok: true });
});

billingRoutes.post("/reads/:id/checkout", rateLimit("write"), async (c) => {
  const who = buyer(c);
  const input = await parseJson(c, seatCheckoutInput);
  return c.json(
    await ordersDomain.startSeatCheckout(money(c), who, c.req.param("id"), input, {
      origin: origin(c),
      isAdmin: (email) => isAdminEmail(c.env, email),
    }),
  );
});

billingRoutes.get("/orders", async (c) =>
  c.json({ orders: await ordersDomain.listOrders(c.get("db"), requireSession(c).id) }),
);

billingRoutes.get("/orders/:id", async (c) =>
  c.json({
    order: await ordersDomain.getOrder(c.get("db"), requireSession(c).id, c.req.param("id")),
  }),
);

billingRoutes.post("/orders/:id/cancel", rateLimit("write"), async (c) =>
  c.json({
    order: await ordersDomain.cancelOrder(money(c), requireSession(c).id, c.req.param("id")),
  }),
);

billingRoutes.post("/orders/:id/refund", rateLimit("write"), async (c) =>
  c.json({
    order: await ordersDomain.refundOrder(money(c), requireSession(c).id, c.req.param("id")),
  }),
);
