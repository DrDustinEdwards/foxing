// Plus on the web, through Stripe.
import { createApiClient, createFoxingQueryClient, FoxingDataProvider, keys } from "@foxing/client";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { BillingSection } from "../app/components/settings/preference-sections";
import { env } from "cloudflare:test";
import { billing, ordersDomain, ordersRepo, paymentsRepo, schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Call,
  type Fake,
  adult,
  covers,
  fakeStripe,
  invoice,
  orderOf,
  paid,
  paymentsOf,
  post,
  profileOf,
  pricedRead,
  startSeat,
  sweep,
} from "./money";
import { callApi, seedUser, DAY, db, json, wipe } from "./test-api";

beforeEach(wipe);

describe("Plus", () => {
  it("opens one checkout per reader, however many times the button is pressed", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    const [a, b] = await Promise.all([
      post(f, "/billing/checkout", "reader", { plan: "monthly" }),
      post(f, "/billing/checkout", "reader", { plan: "monthly" }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const first = await json<{ url: string; orderId: string }>(a);
    expect(first.url).toBe("https://stub.stripe/checkout");
    // Both presses ask Stripe with the same key, so Stripe opens one session.
    expect(new Set(f.asked.sessions.map((s) => s.idempotencyKey))).toEqual(
      new Set([`checkout:${first.orderId}`]),
    );
    expect(f.asked.sessions[0]).toMatchObject({
      line: { priceId: "price_monthly", amountCents: 799 },
      orderId: first.orderId,
    });
    expect(f.asked.sessions[0].expiresAt).toBeGreaterThan(Date.now() / 1000);
    expect(await db().select().from(schema.orders)).toHaveLength(1);
    // The other plan while the first can still be paid would let both be paid.
    expect((await post(f, "/billing/checkout", "reader", { plan: "annual" })).status).toBe(409);
  });

  it("refuses a signed-out caller and a reader who already has Plus", async () => {
    const f = fakeStripe();
    expect((await callApi(f.api, "/billing/checkout", { method: "POST", body: {} })).status).toBe(
      401,
    );
    await seedUser("plus", "plus");
    expect((await post(f, "/billing/checkout", "plus", { plan: "annual" })).status).toBe(409);
    expect(f.asked.sessions).toHaveLength(0);
  });

  it("frees the claim only when Stripe plainly refuses to open a session", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    f.set.checkoutError = new billing.StripeError(
      400,
      "parameter_invalid",
      "POST checkout/sessions",
    );
    expect((await post(f, "/billing/checkout", "reader", { plan: "monthly" })).status).toBe(500);
    const [refused] = await db().select().from(schema.orders);
    expect(refused.status).toBe("expired");

    // A timeout says nothing: the session may exist. The order stays open, and the next press asks for the same session again.
    f.set.checkoutError = new Error("timed out");
    expect((await post(f, "/billing/checkout", "reader", { plan: "monthly" })).status).toBe(500);
    f.set.checkoutError = null;
    const res = await post(f, "/billing/checkout", "reader", { plan: "monthly" });
    expect(res.status).toBe(200);
    const open = (await db().select().from(schema.orders)).filter((o) => o.status === "pending");
    expect(open).toHaveLength(1);
    expect(f.asked.sessions).toMatchObject([{ idempotencyKey: `checkout:${open[0].id}` }]);
  });

  it("makes one Stripe customer for a reader's first two checkouts, and still sells when Stripe makes none", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    const buy = (plan: string) => post(f, "/billing/checkout", "reader", { plan });
    // Being made for another checkout at this moment: this one waits its turn, or there would be two.
    f.set.customerError = new billing.StripeError(409, "idempotency_key_in_use", "POST customers");
    expect((await buy("monthly")).status).toBe(409);
    expect(f.asked.sessions).toEqual([]);
    f.set.customerError = null;
    const both = await Promise.all([buy("monthly"), buy("monthly")]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(f.asked.customers.size).toBe(1);
    expect(f.asked.sessions.map((s) => s.existingCustomerId)).toEqual(["cus_1", "cus_1"]);
    expect((await profileOf("reader")).stripeCustomerId).toBe("cus_1");

    await seedUser("other");
    f.set.customerError = new billing.StripeError(403, null, "POST customers");
    expect((await post(f, "/billing/checkout", "other", { plan: "monthly" })).status).toBe(200);
    expect(f.asked.sessions.at(-1)).toMatchObject({ existingCustomerId: null });
  });

  it("shows a reader back with a new card what is owed and a button to pay it, and only them", () => {
    const section = createElement(BillingSection, {
      tier: "plus",
      status: "past_due",
      from: "web",
      ends: false,
      periodEndLabel: null,
      onUpgrade: null,
    });
    const settings = (search: string, cents?: number) => {
      const queryClient = createFoxingQueryClient();
      if (cents !== undefined) queryClient.setQueryData(keys.amountDue, cents);
      const data = {
        api: createApiClient({}),
        queryClient,
        children: section,
      };
      const Page = () => createElement(FoxingDataProvider, data);
      const router = createMemoryRouter([{ path: "/settings", Component: Page }], {
        initialEntries: [`/settings${search}`],
      });
      return renderToStaticMarkup(createElement(RouterProvider, { router }));
    };
    expect(settings("?billing=card", 799)).toContain("You owe $7.99.");
    expect(settings("?billing=card", 799)).toContain("Pay $7.99");
    expect(settings("?billing=card", 0)).toContain("Nothing more is owed.");
    // No total read yet: nothing to press, and nothing said.
    for (const page of [settings("?billing=card"), settings("")]) {
      expect(page).not.toContain("Pay $");
      expect(page).not.toContain("owed");
    }
  });

  it("stamps a checkout nobody finished when the sweep closes it", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    await post(f, "/billing/checkout", "reader", { plan: "monthly" });
    const made = new Date(Date.now() - 2 * DAY);
    await db().update(schema.orders).set({ createdAt: made, updatedAt: made });
    const now = new Date();
    expect(await paymentsRepo.expireStaleOrders(db(), now)).toBe(1);
    const [order] = await db().select().from(schema.orders);
    expect(order).toMatchObject({ status: "expired", updatedAt: now });
  });

  it("closes a checkout whose key was spent before a setting changed, so the next press works", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    await post(f, "/billing/checkout", "reader", { plan: "monthly" });
    f.set.checkoutError = new billing.StripeError(
      400,
      null,
      "POST checkout/sessions",
      "idempotency_error",
    );
    expect((await post(f, "/billing/checkout", "reader", { plan: "monthly" })).status).toBe(409);
    const [old] = await db().select().from(schema.orders);
    expect(old.status).toBe("expired");
    expect(f.asked.expired).toEqual([`cs_${old.id}`]);

    f.set.checkoutError = null;
    expect((await post(f, "/billing/checkout", "reader", { plan: "monthly" })).status).toBe(200);
  });

  it("turns Plus on for a checkout Stripe took payment for after Foxing had closed it", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    const res = await post(f, "/billing/checkout", "reader", { plan: "monthly" });
    const { orderId } = await json<{ orderId: string }>(res);
    await db().update(schema.orders).set({ status: "expired" });
    await paid(f, orderId, { subscription: "sub_plus", client_reference_id: "reader" });
    expect(await orderOf(orderId)).toMatchObject({
      status: "paid",
      stripeSubscriptionId: "sub_plus",
    });
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");
    // The subscription's own event finds the same order and keeps Plus on.
    await f.send("customer.subscription.updated", { id: "sub_plus", customer: `cus_${orderId}` });
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");
    expect(await db().select().from(schema.orders)).toHaveLength(1);
  });

  it("turns Plus on when Stripe says the checkout was paid, once", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    const { orderId } = await json<{ orderId: string }>(
      await post(f, "/billing/checkout", "reader", { plan: "annual" }),
    );
    f.set.event = {
      id: "evt_paid",
      type: "checkout.session.completed",
      account: null,
      object: {
        id: `cs_${orderId}`,
        payment_status: "paid",
        metadata: { order_id: orderId },
        customer: "cus_1",
        subscription: "sub_reader",
      },
    };
    const hook = () =>
      f.api.fetch(
        new Request("https://test.local/webhooks/stripe", {
          method: "POST",
          headers: { "stripe-signature": "test" },
          body: "{}",
        }),
        env as never,
      );
    expect(await json(await hook())).toEqual({ received: true });
    expect(await profileOf("reader")).toMatchObject({
      subscriptionTier: "plus",
      subscriptionStatus: "active",
      stripeCustomerId: "cus_1",
    });
    expect(await orderOf(orderId)).toMatchObject({
      status: "paid",
      stripeSubscriptionId: "sub_reader",
    });
    // A replay would show: put the tier back, then deliver the same event again.
    await db().update(schema.profiles).set({ subscriptionTier: "free" });
    expect(await json(await hook())).toEqual({ received: true, duplicate: true });
    expect((await profileOf("reader")).subscriptionTier).toBe("free");
  });

  /** A reader on Plus by a paid checkout, and one event about their subscription or its invoice. */
  async function subscribed(f: Fake) {
    await seedUser("reader");
    const { orderId } = await json<{ orderId: string }>(
      await post(f, "/billing/checkout", "reader", { plan: "monthly" }),
    );
    await paid(f, orderId, { customer: "cus_1", subscription: "sub_plus", payment_intent: null });
    return orderId;
  }
  const plus = { sub: "sub_plus" };
  const fails = (f: Fake, over: Call = {}) => {
    const now = { status: "past_due", ...over };
    f.set.subs.set("sub_plus", now);
    f.set.current = now;
  };

  it("gives back a first month paid after its reader deleted their account, whichever event comes first", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    const { orderId } = await json<{ orderId: string }>(
      await post(f, "/billing/checkout", "reader", { plan: "monthly" }),
    );
    f.set.current = null; // nothing is subscribed to until the checkout is paid
    await callApi(f.api, "/account", { method: "DELETE", user: "reader", body: {} });
    // Paid in another tab all the same, and the invoice is heard of before the checkout.
    await db().update(schema.orders).set({ status: "pending" });
    await invoice(f, "in_1", { ...plus, orderId, amount_paid: 799 });
    expect(await paymentsOf(orderId)).toHaveLength(1);
    expect(f.asked.refunds).toEqual([]);
    await paid(f, orderId, { customer: "cus_1", subscription: "sub_plus", payment_intent: null });
    expect(f.asked.ended).toContainEqual({ id: "sub_plus", when: "now" });
    expect(f.asked.refunds).toMatchObject([{ paymentIntentId: "pi_in_1", amountCents: 799 }]);
    expect((await paymentsOf(orderId))[0].refundedCents).toBe(799);
  });

  it("writes each payment down as a seat's is, and keeps all of it", async () => {
    const f = fakeStripe();
    const orderId = await subscribed(f);
    await invoice(f, "in_1", { ...plus, amount_paid: 799 });
    await invoice(f, "in_1", { ...plus, amount_paid: 799 });
    expect(await paymentsOf(orderId)).toMatchObject([
      { amountCents: 799, stripePaymentIntentId: "pi_in_1", leaderId: null, recovered: false },
    ]);
    await sweep(f);
    expect(f.asked.transfers).toEqual([]);
    expect((await paymentsOf(orderId))[0].settledAt).not.toBeNull();
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");
  });

  it("writes down what Stripe charged, not the price Foxing shows, and Plus is on", async () => {
    const f = fakeStripe();
    const orderId = await subscribed(f);
    await invoice(f, "in_1", { ...plus, amount_paid: 899 });
    expect(await paymentsOf(orderId)).toMatchObject([{ amountCents: 899 }]);
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");
  });

  it("settles an invoice of an ended Plus by the time it was for: sent back only when all of it is past the end", async () => {
    const f = fakeStripe();
    const orderId = await subscribed(f);
    const endedAt = Math.floor(Date.now() / 1000);
    const at = (days: number) => endedAt + days * 86400;
    fails(f, { status: "canceled", endedAt });
    await f.send("customer.subscription.deleted", { id: "sub_plus", customer: "cus_1" });
    expect((await profileOf("reader")).subscriptionTier).toBe("free");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const kept = () => log.mock.calls.map(String).filter((l) => l.includes("late_event_kept"));
    const month = { ...plus, amount_paid: 799 };
    const ids = async () => (await paymentsOf(orderId)).map((p) => p.stripePaymentIntentId).sort();

    // All of it past the end: it bought nothing.
    await invoice(f, "in_after", { ...month, ...covers(at(0), at(30)) });
    expect(f.asked.refunds).toMatchObject([{ paymentIntentId: "pi_in_after", amountCents: 799 }]);
    expect(await ids()).toEqual([]);
    expect(kept()).toEqual([]);

    // All used, however close to the end it was paid; part used; and one whose lines do not say: a person decides.
    const paid_at = endedAt - 60;
    await invoice(f, "in_all", {
      ...month,
      ...covers(at(-30), at(0)),
      status_transitions: { paid_at },
    });
    expect(kept().at(-1)).toContain('"served":"all"');
    await invoice(f, "in_part", { ...month, ...covers(at(-10), at(20)) });
    expect(kept().at(-1)).toContain('"served":"part"');
    await invoice(f, "in_untold", month);
    expect(kept().at(-1)).toContain('"served":"unknown"');
    log.mockRestore();
    await sweep(f);
    expect(f.asked.refunds).toHaveLength(1);
    expect(await ids()).toEqual(["pi_in_all", "pi_in_part", "pi_in_untold"]);
    expect((await profileOf("reader")).subscriptionTier).toBe("free");
  });

  it("says once that the card failed, stays through the grace, and ends before a second month is charged", async () => {
    const f = fakeStripe();
    const orderId = await subscribed(f);
    await invoice(f, "in_1", { ...plus, amount_paid: 799 });
    fails(f, { currentPeriodEnd: Math.floor(Date.now() / 1000) + 30 * 86400 });
    await invoice(f, "in_2", { ...plus, type: "invoice.payment_failed" });
    await invoice(f, "in_2", { ...plus, type: "invoice.payment_failed" });
    expect(
      (await db().select().from(schema.notifications)).filter((n) => n.type === "payment_problem"),
    ).toMatchObject([{ userId: "reader", body: "Update your card to keep Foxing Plus." }]);
    expect(await orderOf(orderId)).toMatchObject({ status: "past_due" });
    await sweep(f, new Date(Date.now() + 26 * DAY));
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");
    expect(f.asked.ended).toEqual([]);
    await sweep(f, new Date(Date.now() + 27 * DAY + 60_000));
    expect(f.asked.ended).toEqual([{ id: "sub_plus", when: "now" }]);
    expect((await profileOf("reader")).subscriptionTier).toBe("free");
    expect(await orderOf(orderId)).toMatchObject({ status: ordersRepo.CANCELED });
  });

  it("ends at once when the first charge fails: a card that never paid gets no grace", async () => {
    const f = fakeStripe();
    await subscribed(f);
    fails(f, { currentPeriodEnd: Math.floor(Date.now() / 1000) + 30 * 86400 });
    await f.send("customer.subscription.updated", { id: "sub_plus", customer: "cus_1" });
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");
    // There is nothing to keep, so nothing is said about keeping it.
    expect(await db().select().from(schema.notifications)).toEqual([]);
    await sweep(f);
    expect(f.asked.ended).toEqual([{ id: "sub_plus", when: "now" }]);
    expect((await profileOf("reader")).subscriptionTier).toBe("free");
  });

  it("gives the grace to a subscriber whose payments were never written down here, when Stripe says they paid", async () => {
    const f = fakeStripe();
    const orderId = await subscribed(f);
    f.set.paidBefore.add("sub_plus");
    fails(f, { currentPeriodEnd: Math.floor(Date.now() / 1000) + 365 * 86400 });
    await db().update(schema.orders).set({ priceKind: "annual" });
    await f.send("customer.subscription.updated", { id: "sub_plus", customer: "cus_1" });
    await db()
      .update(schema.orders)
      .set({ updatedAt: new Date(0) });
    await sweep(f, new Date(Date.now() + 26 * DAY));
    expect(f.asked.ended).toEqual([]);
    // Looked at and left, it goes behind the others waiting to be looked at.
    expect((await orderOf(orderId)).updatedAt.getTime()).toBeGreaterThan(0);
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");
    // A year's subscription gets the same 27 days, not a year of them.
    await sweep(f, new Date(Date.now() + 27 * DAY + 60_000));
    expect(f.asked.ended).toEqual([{ id: "sub_plus", when: "now" }]);
    expect(await orderOf(orderId)).toMatchObject({ status: ordersRepo.CANCELED });
  });

  it("marks a payment that came in after its card failed, and pays what is owed with a new card", async () => {
    const f = fakeStripe();
    const orderId = await subscribed(f);
    await invoice(f, "in_1", { ...plus, amount_paid: 799 });
    const pay = (amountCents: number) => post(f, "/billing/pay-due", "reader", { amountCents });
    const due = async () => json(await callApi(f.api, "/billing/due", { user: "reader" }));
    // Nothing is owed: nothing is asked of Stripe.
    expect(await due()).toEqual({ amountCents: 0 });
    expect(await json(await pay(0))).toEqual({ paid: 0, owed: 0 });
    fails(f);
    await invoice(f, "in_2", { ...plus, type: "invoice.payment_failed" });

    const portal = await post(f, "/billing/portal?card=1", "reader");
    expect(await json(portal)).toEqual({ url: "https://stub.stripe/portal" });
    expect(f.asked.portals).toEqual([
      {
        customerId: "cus_1",
        returnUrl: "https://test.local/settings?billing=card",
        updateCard: true,
      },
    ]);
    // The total is shown first, and one that is no longer what is owed charges nothing.
    expect(await due()).toEqual({ amountCents: 799 });
    f.set.dueCents = 899;
    expect((await pay(799)).status).toBe(409);
    expect(f.asked.paidDue).toEqual([]);
    f.set.dueCents = 799;
    // The new card is declined: it is still owed, and the reader is told so.
    f.set.cardRefused = true;
    expect(await json(await pay(799))).toEqual({ paid: 0, owed: 1 });
    f.set.cardRefused = false;
    expect(await json(await pay(799))).toEqual({ paid: 1, owed: 0 });
    expect(f.asked.paidDue).toEqual([["sub_plus"], ["sub_plus"]]);

    f.set.subs.set("sub_plus", { status: "active" });
    f.set.current = { status: "active" };
    await invoice(f, "in_2", { ...plus, amount_paid: 799 });
    expect((await paymentsOf(orderId)).map((p) => p.recovered).sort()).toEqual([false, true]);
    expect(await orderOf(orderId)).toMatchObject({ status: "paid" });
    // The ordinary billing pages are still one press away.
    await post(f, "/billing/portal", "reader");
    expect(f.asked.portals[1]).toMatchObject({
      returnUrl: "https://test.local/settings",
      updateCard: false,
    });
  });

  it("stops renewing when a bank disputes a payment, and ends when the bank gives the money back", async () => {
    const f = fakeStripe();
    const orderId = await subscribed(f);
    await invoice(f, "in_1", { ...plus, amount_paid: 7999 });
    const dispute = { id: "dp_1", payment_intent: "pi_in_1", amount: 7999 };
    await f.send("charge.dispute.created", { ...dispute, status: "needs_response" });
    expect(f.asked.ended).toEqual([{ id: "sub_plus", when: "period_end" }]);
    // Until the bank decides, they keep what they paid for.
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");
    expect(await orderOf(orderId)).toMatchObject({ status: "paid" });
    // Plus is Foxing's own sale: no leader has a share to hear about.
    const types = async () => (await db().select().from(schema.notifications)).map((n) => n.type);
    expect(await types()).toEqual([]);

    await f.send("charge.dispute.closed", { ...dispute, status: "lost" });
    expect(f.asked.ended[1]).toEqual({ id: "sub_plus", when: "now" });
    await f.send("customer.subscription.deleted", { id: "sub_plus", customer: "cus_1" });
    expect((await profileOf("reader")).subscriptionTier).toBe("free");
    expect(await orderOf(orderId)).toMatchObject({
      status: ordersRepo.CANCELED,
      refundedCents: 7999,
    });
    expect(await types()).toEqual(["money_back"]);
  });

  it("follows the customer's current subscription, not the event's", async () => {
    const f = fakeStripe();
    await seedUser("reader", "plus", { stripeCustomerId: "cus_1" });
    // A subscriber from before orders existed: the first event gives them their order.
    f.set.current = { id: "sub_old", status: "past_due" };
    await f.send("customer.subscription.updated", { id: "sub_old", customer: "cus_1" });
    expect(await db().select().from(schema.orders)).toMatchObject([
      { kind: "plus", status: "past_due", stripeSubscriptionId: "sub_old", userId: "reader" },
    ]);
    // Stripe is still retrying the card, so Plus stays.
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");

    // They subscribe again; then a late event about the old subscription arrives saying it ended.
    f.set.current = { id: "sub_new", status: "active" };
    await f.send("customer.subscription.deleted", { id: "sub_old", customer: "cus_1" });
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");
    const rows = await db().select().from(schema.orders);
    expect(rows.find((o) => o.stripeSubscriptionId === "sub_old")?.status).toBe(
      ordersRepo.CANCELED,
    );
    expect(rows.find((o) => o.stripeSubscriptionId === "sub_new")?.status).toBe("paid");

    f.set.current = { id: "sub_new", status: "canceled" };
    await f.send("customer.subscription.deleted", { id: "sub_new", customer: "cus_1" });
    expect(await profileOf("reader")).toMatchObject({
      subscriptionTier: "free",
      subscriptionStatus: "canceled",
    });
  });

  it("links a paid checkout that names its reader but no order", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    await f.send("checkout.session.completed", {
      id: "cs_before",
      payment_status: "paid",
      client_reference_id: "reader",
      customer: "cus_before",
      subscription: "sub_before",
    });
    expect(await profileOf("reader")).toMatchObject({
      subscriptionTier: "plus",
      stripeCustomerId: "cus_before",
    });
    expect(await db().select().from(schema.orders)).toMatchObject([
      { kind: "plus", status: "paid", userId: "reader" },
    ]);
  });

  it("keeps the customer a reader already has", async () => {
    const f = fakeStripe();
    await seedUser("reader", "free", {
      stripeCustomerId: "cus_first",
      subscriptionStatus: "canceled",
    });
    const { orderId } = await json<{ orderId: string }>(
      await post(f, "/billing/checkout", "reader", { plan: "monthly" }),
    );
    expect(f.asked.sessions[0]).toMatchObject({ existingCustomerId: "cus_first" });
    await paid(f, orderId, { customer: "cus_second", subscription: "sub_1", payment_intent: null });
    expect((await profileOf("reader")).stripeCustomerId).toBe("cus_first");
  });

  it("stops every subscription before an account is deleted", async () => {
    const f = fakeStripe();
    await seedUser("reader", "plus", { stripeCustomerId: "cus_1" });
    await pricedRead("r1", { priceKind: "monthly" });
    await db().insert(schema.orders).values({
      userId: "reader",
      kind: "seat",
      clubId: "r1",
      priceKind: "monthly",
      amountCents: 1000,
      currency: "usd",
      status: "paid",
      stripeSubscriptionId: "sub_seat",
    });
    const res = await callApi(f.api, "/account", { method: "DELETE", user: "reader", body: {} });
    expect(res.status).toBe(204);
    expect(f.asked.ended).toEqual([
      { id: "sub_plus", when: "now" },
      { id: "sub_seat", when: "now" },
    ]);
    // Their cards and details leave Stripe with them.
    expect(f.asked.customersDeleted).toEqual(["cus_1"]);
    // Should the deletion fail after this, the account no longer names a customer Stripe does not have.
    await seedUser("staying", "free", { stripeCustomerId: "cus_9" });
    await ordersDomain.endBuyerBilling(f.m, "staying");
    expect((await profileOf("staying")).stripeCustomerId).toBeNull();

    // A checkout left open in another tab is closed at Stripe. Paid all the same, it has nobody to seat: the money goes back.
    await pricedRead("r2");
    await adult("leaving");
    const open = await startSeat(f, "r2", "leaving");
    await callApi(f.api, "/account", { method: "DELETE", user: "leaving", body: {} });
    expect(f.asked.expired).toEqual([`cs_${open}`]);
    await db().update(schema.orders).set({ status: "pending" }).where(eq(schema.orders.id, open));
    await paid(f, open);
    expect(await orderOf(open)).toMatchObject({ status: "expired", userId: null });
    await sweep(f);
    expect(f.asked.refunds).toMatchObject([{ paymentIntentId: `pi_${open}`, amountCents: 1000 }]);
    expect(f.asked.transfers).toHaveLength(0);

    // Stripe refusing to stop one does not keep the account: it is logged, and the deletion goes on.
    await seedUser("other", "plus", { stripeCustomerId: "cus_2" });
    f.set.current = undefined;
    f.client.endSubscription = async () => {
      throw new Error("Stripe said no");
    };
    const gone = await callApi(f.api, "/account", { method: "DELETE", user: "other", body: {} });
    expect(gone.status).toBe(204);

    // Nor does Stripe failing to say what the reader subscribes to.
    await seedUser("third", "plus", { stripeCustomerId: "cus_3" });
    f.client.getCurrentSubscription = async () => {
      throw new Error("Stripe is down");
    };
    f.client.deleteCustomer = async () => {
      throw new Error("Stripe is down");
    };
    const third = await callApi(f.api, "/account", { method: "DELETE", user: "third", body: {} });
    expect(third.status).toBe(204);

    // What Stripe would not end is tried again by the five-minute job until it is, and then let go.
    const left = async () =>
      (await db().select().from(schema.leftBilling)).map((r) => r.stripeId).sort();
    expect(await left()).toEqual(["cus_3", "sub_plus"]);
    await sweep(f);
    expect(await left()).toEqual(["cus_3", "sub_plus"]);
    // An account whose deletion failed after its customer was left to delete is still here, and stops naming that customer.
    await seedUser("stayed", "free", { stripeCustomerId: "cus_4" });
    await db()
      .insert(schema.leftBilling)
      .values({ stripeId: "cus_4", leftAt: new Date(0) });
    const ended: string[] = [];
    const deleted: string[] = [];
    f.client.endSubscription = async (id) => void ended.push(id);
    f.client.deleteCustomer = async (id) => void deleted.push(id);
    await sweep(f);
    expect(ended).toEqual(["sub_plus"]);
    expect(deleted.sort()).toEqual(["cus_3", "cus_4"]);
    expect(await left()).toEqual([]);
    expect((await profileOf("stayed")).stripeCustomerId).toBeNull();

    // A long backlog is taken 50 at a time, the longest untried first.
    const backlog = Array.from({ length: 51 }, (_, i) => ({
      stripeId: `sub_old_${String(i).padStart(2, "0")}`,
      leftAt: new Date(i * 1000),
    }));
    await db().insert(schema.leftBilling).values(backlog.slice(0, 40));
    await db().insert(schema.leftBilling).values(backlog.slice(40));
    ended.length = 0;
    await sweep(f);
    expect(ended).toEqual(backlog.slice(0, 50).map((row) => row.stripeId));
    expect(await left()).toEqual(["sub_old_50"]);
  });
});

describe("the app store's age range", () => {
  it("under 18 takes back and refuses the 18-or-older confirm until the store says 18 or over", async () => {
    const f = fakeStripe();
    await adult("reader");
    const signal = (lowerBound: number | null, upperBound: number | null) =>
      post(f, "/me/age-signal", "reader", { source: "apple", lowerBound, upperBound });
    // A range that says neither changes nothing.
    expect((await signal(16, null)).status).toBe(200);
    expect((await profileOf("reader")).adultConfirmedAt).not.toBeNull();

    // A seat's checkout already open is closed with it.
    await pricedRead("r1");
    const open = await startSeat(f, "r1", "reader");
    await signal(13, 15);
    expect(f.asked.expired).toEqual([`cs_${open}`]);
    expect((await orderOf(open)).status).toBe("expired");
    expect(await profileOf("reader")).toMatchObject({ adultConfirmedAt: null });
    expect((await profileOf("reader")).storeUnder18At).not.toBeNull();
    const refused = await post(f, "/me/adult", "reader");
    expect(refused.status).toBe(403);
    expect(await json<{ code: string }>(refused)).toMatchObject({ code: "adult_required" });

    await signal(18, null);
    expect((await profileOf("reader")).storeUnder18At).toBeNull();
    expect((await post(f, "/me/adult", "reader")).status).toBe(200);
    // The profile carries the confirm and the server's rule for what the phone may show about buying.
    const me = await json<{ profile: Record<string, unknown> }>(
      await callApi(f.api, "/me", { user: "reader" }),
    );
    expect(me.profile).toMatchObject({
      adultConfirmedAt: expect.any(Number),
      plusFrom: null,
      plusInAppRegions: ["USA", "US"],
      seatLinkRegions: { ios: ["USA"], android: [] },
      plusProducts: {
        ios: { monthly: "app.foxing.plus.monthly" },
        android: { yearly: "plus:yearly" },
      },
    });
    expect((await post(f, "/me/age-signal", "reader", { source: "web" })).status).toBe(422);
  });
});
