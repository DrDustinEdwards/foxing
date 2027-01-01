// Buying and stopping: Plus, or a seat in a read. These routes open an order and send the buyer to Stripe; only
// Stripe's events (webhooks.ts) say an order is paid. An unconfigured Stripe answers 503.
import { Hono } from "hono";
import { isAdminEmail } from "@dustinedwards/site-runtime/access";
import {
  ageSignalInput,
  billingCheckoutInput,
  clubMoneyDomain,
  clubsRepo,
  ageDomain,
  giveInput,
  meetingMoneyInput,
  ordersDomain,
  payDueInput,
  seatBilling,
  seatCheckoutInput,
  seesMoneyInput,
  startBookCheckout,
  views,
  joinReadInput,
} from "@foxing/core";
import type { Context } from "hono";
import { errors } from "../error";
import { parseJson, parseOptionalJson, requireOpen, requireSession } from "../http";
import { z } from "zod";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

export const billingRoutes = new Hono<Env>();

export const money = (c: Context<Env>) => ({ db: c.get("db"), client: c.get("billing").client });
export const origin = (c: Context<Env>) => new URL(c.req.url).origin;
const buyer = (c: Context<Env>) => {
  const session = requireSession(c);
  // A phone app names the store whose billing it pays by; the website names none and pays by card.
  const store = z.enum(["apple", "google"]).optional().parse(c.req.query("store"));
  return { userId: session.id, email: session.email, store };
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
  // `card`: straight to Stripe's new-card step, and back to the page that offers to pay what is owed with it.
  const updateCard = c.req.query("card") === "1";
  return c.json(
    await c.get("billing").client.createPortalSession({
      customerId,
      returnUrl: `${origin(c)}/settings${updateCard ? "?billing=card" : ""}`,
      updateCard,
    }),
  );
});

billingRoutes.get("/billing/due", async (c) =>
  c.json(await ordersDomain.amountDue(money(c), requireSession(c).id)),
);

billingRoutes.post("/billing/pay-due", rateLimit("write"), async (c) => {
  const userId = requireSession(c).id;
  const { amountCents } = await parseJson(c, payDueInput);
  return c.json(await ordersDomain.payWithNewCard(money(c), userId, amountCents));
});

billingRoutes.post("/me/adult", rateLimit("write"), async (c) => {
  const adultConfirmedAt = await ageDomain.confirmAdult(c.get("db"), requireSession(c).id);
  return c.json({ adultConfirmedAt });
});

billingRoutes.post("/me/age-signal", rateLimit("write"), async (c) => {
  const signal = await parseJson(c, ageSignalInput);
  await ageDomain.sendAgeSignal(money(c), requireSession(c).id, signal);
  return c.json({ ok: true });
});

billingRoutes.post("/reads/:id/checkout", rateLimit("write"), async (c) => {
  const who = buyer(c);
  const input = await parseJson(c, seatCheckoutInput);
  return c.json(
    await ordersDomain.startSeatCheckout(money(c), who, c.req.param("id"), input, selling(c)),
  );
});

// A club's money beyond a seat (core domain/club-money.ts).

const selling = (c: Context<Env>) => ({
  origin: origin(c),
  isAdmin: (email: string) => isAdminEmail(c.env, email),
});

billingRoutes.put("/meetings/:id/money", rateLimit("write"), async (c) => {
  const db = c.get("db");
  const userId = requireSession(c).id;
  const input = await parseJson(c, meetingMoneyInput);
  if (input.priceCents)
    requireOpen(c, "money", (await clubsRepo.getMeetingById(db, c.req.param("id")))?.priceCents);
  const { isAdmin } = selling(c);
  const set = await clubMoneyDomain.setMeetingMoney(
    db,
    userId,
    c.req.param("id"),
    input,
    seatBilling(money(c), isAdmin).payoutsEnabled,
  );
  const [meeting] = await views.readMeetings(db, [set], userId);
  return c.json({ meeting });
});

billingRoutes.post("/meetings/:id/checkout", rateLimit("write"), async (c) => {
  requireOpen(c, "money");
  return c.json(
    await clubMoneyDomain.startMeetingCheckout(money(c), buyer(c), c.req.param("id"), selling(c)),
  );
});

billingRoutes.post("/reads/:id/gift", rateLimit("write"), async (c) => {
  requireOpen(c, "money");
  return c.json(
    await clubMoneyDomain.startGiftCheckout(money(c), buyer(c), c.req.param("id"), selling(c)),
  );
});

billingRoutes.get("/reads/:id/gifts", async (c) =>
  c.json({
    gifts: await clubMoneyDomain.listGifts(c.get("db"), requireSession(c).id, c.req.param("id")),
  }),
);

billingRoutes.post("/gifts/:code/claim", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const input = await parseOptionalJson(c, joinReadInput);
  return c.json(await clubMoneyDomain.claimGift(money(c), session.id, c.req.param("code"), input));
});

billingRoutes.post("/reads/:id/give", rateLimit("write"), async (c) => {
  requireOpen(c, "money");
  const who = buyer(c);
  const { amountCents } = await parseJson(c, giveInput);
  return c.json(
    await clubMoneyDomain.startGive(money(c), who, c.req.param("id"), amountCents, selling(c)),
  );
});

billingRoutes.post("/releases/:id/checkout", rateLimit("write"), async (c) => {
  requireOpen(c, "writers");
  return c.json(await startBookCheckout(money(c), buyer(c), c.req.param("id"), selling(c)));
});

billingRoutes.put("/reads/:id/members/:userId/sees-money", rateLimit("write"), async (c) => {
  const { seesMoney } = await parseJson(c, seesMoneyInput);
  await clubMoneyDomain.setSeesMoney(
    c.get("db"),
    requireSession(c).id,
    c.req.param("id"),
    c.req.param("userId"),
    seesMoney,
  );
  return c.json({ ok: true });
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
