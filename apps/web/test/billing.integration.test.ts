// Plus, on the web through Stripe and on a phone through its store.
import { env } from "cloudflare:test";
import { billing, orderEvents, ordersDomain, ordersRepo, schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  type Call,
  type Fake,
  adult,
  fakeStripe,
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
      line: { priceId: "price_monthly" },
      trialDays: 7,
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
        customer: "cus_reader",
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
      stripeCustomerId: "cus_reader",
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

  it("refuses an event whose signature does not verify", async () => {
    const f = fakeStripe();
    const res = await f.api.fetch(
      new Request("https://test.local/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": "forged" },
        body: "{}",
      }),
      env as never,
    );
    expect(res.status).toBe(403);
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
  const invoice = (f: Fake, type: string, id: string) =>
    f.send(type, {
      id,
      customer: "cus_1",
      amount_paid: type === "invoice.paid" ? 799 : 0,
      parent: { type: "subscription_details", subscription_details: { subscription: "sub_plus" } },
    });
  const fails = (f: Fake, over: Call = {}) => {
    const now = { status: "past_due", ...over };
    f.set.subs.set("sub_plus", now);
    f.set.current = now;
  };

  it("writes each payment down as a seat's is, and keeps all of it", async () => {
    const f = fakeStripe();
    const orderId = await subscribed(f);
    await invoice(f, "invoice.paid", "in_1");
    await invoice(f, "invoice.paid", "in_1");
    expect(await paymentsOf(orderId)).toMatchObject([
      { amountCents: 799, stripePaymentIntentId: "pi_in_1", leaderId: null, recovered: false },
    ]);
    await sweep(f);
    expect(f.asked.transfers).toEqual([]);
    expect((await paymentsOf(orderId))[0].settledAt).not.toBeNull();
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");
  });

  it("sends back an invoice paid after Plus had ended", async () => {
    const f = fakeStripe();
    const orderId = await subscribed(f);
    fails(f, { status: "canceled" });
    await f.send("customer.subscription.deleted", { id: "sub_plus", customer: "cus_1" });
    expect((await profileOf("reader")).subscriptionTier).toBe("free");
    await invoice(f, "invoice.paid", "in_late");
    expect(f.asked.refunds).toMatchObject([{ paymentIntentId: "pi_in_late", amountCents: 799 }]);
    expect(await paymentsOf(orderId)).toEqual([]);
    expect((await profileOf("reader")).subscriptionTier).toBe("free");
  });

  it("says once that the card failed, stays through the grace, and ends before a second month is charged", async () => {
    const f = fakeStripe();
    const orderId = await subscribed(f);
    await invoice(f, "invoice.paid", "in_1");
    fails(f, { currentPeriodEnd: Math.floor(Date.now() / 1000) + 30 * 86400 });
    await invoice(f, "invoice.payment_failed", "in_2");
    await invoice(f, "invoice.payment_failed", "in_2");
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

  it("ends at once when the trial's first charge fails: a card that never paid gets no grace", async () => {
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
    await sweep(f, new Date(Date.now() + 26 * DAY));
    expect(f.asked.ended).toEqual([]);
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");
    // A year's subscription gets the same 27 days, not a year of them.
    await sweep(f, new Date(Date.now() + 27 * DAY + 60_000));
    expect(f.asked.ended).toEqual([{ id: "sub_plus", when: "now" }]);
    expect(await orderOf(orderId)).toMatchObject({ status: ordersRepo.CANCELED });
  });

  it("marks a payment that came in after its card failed, and pays what is owed with a new card", async () => {
    const f = fakeStripe();
    const orderId = await subscribed(f);
    await invoice(f, "invoice.paid", "in_1");
    // Nothing is owed: nothing is asked of Stripe.
    expect(await json(await post(f, "/billing/pay-due", "reader"))).toEqual({ paid: 0, owed: 0 });
    fails(f);
    await invoice(f, "invoice.payment_failed", "in_2");

    const portal = await post(f, "/billing/portal?card=1", "reader");
    expect(await json(portal)).toEqual({ url: "https://stub.stripe/portal" });
    expect(f.asked.portals).toEqual([
      {
        customerId: "cus_1",
        returnUrl: "https://test.local/settings?billing=card",
        updateCard: true,
      },
    ]);
    // The new card is declined: it is still owed, and the reader is told so.
    f.set.cardRefused = true;
    expect(await json(await post(f, "/billing/pay-due", "reader"))).toEqual({ paid: 0, owed: 1 });
    f.set.cardRefused = false;
    expect(await json(await post(f, "/billing/pay-due", "reader"))).toEqual({ paid: 1, owed: 0 });
    expect(f.asked.paidDue).toEqual([["sub_plus"], ["sub_plus"]]);

    f.set.subs.set("sub_plus", { status: "active" });
    f.set.current = { status: "active" };
    await invoice(f, "invoice.paid", "in_2");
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
    await f.send("invoice.paid", {
      id: "in_1",
      customer: "cus_1",
      amount_paid: 7999,
      parent: { type: "subscription_details", subscription_details: { subscription: "sub_plus" } },
    });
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
    // Someone who only ever bought a seat has a Stripe customer too, and has never had the trial.
    await seedUser("seated", "free", { stripeCustomerId: "cus_seat" });
    await post(f, "/billing/checkout", "seated", { plan: "monthly" });
    expect(f.asked.sessions.pop()).toMatchObject({ trialDays: 7, existingCustomerId: "cus_seat" });
    const { orderId } = await json<{ orderId: string }>(
      await post(f, "/billing/checkout", "reader", { plan: "monthly" }),
    );
    // No free trial the second time, and the session is opened on their customer.
    expect(f.asked.sessions[0]).toMatchObject({ trialDays: null, existingCustomerId: "cus_first" });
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
    const third = await callApi(f.api, "/account", { method: "DELETE", user: "third", body: {} });
    expect(third.status).toBe(204);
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

describe("Plus bought in the phone app", () => {
  const hook = (f: Fake, event: Call, secret = "rc-secret") =>
    f.api.fetch(
      new Request("https://test.local/webhooks/revenuecat", {
        method: "POST",
        headers: { authorization: secret, "content-type": "application/json" },
        body: JSON.stringify({ api_version: "1.0", event }),
      }),
      { ...env, REVENUECAT_WEBHOOK_SECRET: "rc-secret" } as never,
    );
  const t0 = Date.now();
  const event = (id: string, type: string, over: Call = {}) => ({
    id,
    type,
    app_user_id: "reader",
    store: "APP_STORE",
    original_transaction_id: "apple_1",
    environment: "PRODUCTION",
    entitlement_ids: ["plus"],
    event_timestamp_ms: t0,
    purchased_at_ms: t0,
    expiration_at_ms: t0 + 30 * DAY,
    price_in_purchased_currency: 7.99,
    currency: "USD",
    ...over,
  });

  it("turns Plus on and off by RevenueCat's events", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    expect((await hook(f, event("rc_1", "INITIAL_PURCHASE"), "wrong")).status).toBe(403);
    expect((await profileOf("reader")).subscriptionTier).toBe("free");
    expect((await hook(f, event("rc_1", "INITIAL_PURCHASE"))).status).toBe(200);
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");
    // Settings can send the reader to the right place to manage it.
    const me = await json<{ profile: { plusFrom: string } }>(
      await callApi(f.api, "/me", { user: "reader" }),
    );
    expect(me.profile.plusFrom).toBe("apple");
    expect(await db().select().from(schema.orders)).toMatchObject([
      {
        kind: "plus",
        provider: "apple",
        providerRef: "apple_1",
        status: "paid",
        amountCents: 799,
        priceKind: "monthly",
      },
    ]);

    await hook(
      f,
      event("rc_2", "RENEWAL", {
        event_timestamp_ms: t0 + 30 * DAY,
        expiration_at_ms: t0 + 60 * DAY,
      }),
    );
    // An older event arriving late, and a repeat, change nothing.
    await hook(f, event("rc_0", "BILLING_ISSUE", { event_timestamp_ms: t0 - DAY }));
    await hook(f, event("rc_2", "EXPIRATION", { event_timestamp_ms: t0 + 90 * DAY }));
    const [order] = await db().select().from(schema.orders);
    expect(order).toMatchObject({ status: "paid" });
    expect(order.periodEnd?.getTime()).toBe(t0 + 60 * DAY);
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");

    await hook(
      f,
      event("rc_3", "EXPIRATION", {
        event_timestamp_ms: t0 + 61 * DAY,
        expiration_at_ms: t0 + 60 * DAY,
      }),
    );
    expect((await db().select().from(schema.orders))[0].status).toBe(ordersRepo.CANCELED);
    expect((await profileOf("reader")).subscriptionTier).toBe("free");
  });

  it("counts only a real purchase of Plus", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    // A store's test purchase, another product, and an event that is not about a subscription's state.
    await hook(f, event("rc_1", "INITIAL_PURCHASE", { environment: "SANDBOX" }));
    await hook(f, event("rc_2", "INITIAL_PURCHASE", { entitlement_ids: ["other"] }));
    await hook(f, event("rc_3", "TEST"));
    expect(await db().select().from(schema.orders)).toHaveLength(0);
    expect((await profileOf("reader")).subscriptionTier).toBe("free");
  });

  it("keeps Plus while the store retries a failed card, and ends it at once on a refund", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    await hook(f, event("rc_1", "INITIAL_PURCHASE", { expiration_at_ms: t0 - DAY }));
    // The paid time is over and the store is still trying the card: RevenueCat has not said it expired.
    await hook(
      f,
      event("rc_2", "BILLING_ISSUE", { event_timestamp_ms: t0 + 1, expiration_at_ms: t0 - DAY }),
    );
    expect((await db().select().from(schema.orders))[0].status).toBe("past_due");
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");
    await hook(f, event("rc_3", "RENEWAL", { event_timestamp_ms: t0 + 2 }));
    // Canceling runs to the end of the paid time; a refund by the store does not.
    await hook(
      f,
      event("rc_4", "CANCELLATION", { event_timestamp_ms: t0 + 3, cancel_reason: "UNSUBSCRIBE" }),
    );
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");
    await hook(
      f,
      event("rc_5", "CANCELLATION", {
        event_timestamp_ms: t0 + 4,
        cancel_reason: "CUSTOMER_SUPPORT",
      }),
    );
    expect((await profileOf("reader")).subscriptionTier).toBe("free");
  });

  it("moves with the store account to the reader who restores it", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    await seedUser("other");
    await hook(f, event("rc_1", "INITIAL_PURCHASE"));
    await hook(f, {
      id: "rc_2",
      type: "TRANSFER",
      environment: "PRODUCTION",
      store: "APP_STORE",
      event_timestamp_ms: t0 + 1,
      transferred_from: ["reader"],
      transferred_to: ["other"],
    });
    expect((await profileOf("reader")).subscriptionTier).toBe("free");
    expect((await profileOf("other")).subscriptionTier).toBe("plus");
    expect(await db().select().from(schema.orders)).toMatchObject([{ userId: "other" }]);
    // The reader it left can buy Plus on the web.
    expect((await post(f, "/billing/checkout", "reader", { plan: "monthly" })).status).toBe(200);
  });

  it("follows a reader who deleted their account and came back", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    await hook(f, event("rc_1", "INITIAL_PURCHASE"));
    // Deleting the account keeps the order without its buyer; the store goes on charging.
    await db().update(schema.orders).set({ userId: null });
    await seedUser("again");
    await hook(
      f,
      event("rc_2", "RENEWAL", { app_user_id: "again", event_timestamp_ms: t0 + 30 * DAY }),
    );
    expect(await db().select().from(schema.orders)).toMatchObject([{ userId: "again" }]);
    expect((await profileOf("again")).subscriptionTier).toBe("plus");
  });

  it("is ended by the nightly compare when its end was never reported", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    await hook(f, event("rc_1", "INITIAL_PURCHASE"));
    const soon = new Date(t0 + 40 * DAY);
    expect(await orderEvents.compareWithStripe(f.m, soon)).toMatchObject({ corrected: 0 });
    expect((await profileOf("reader")).subscriptionTier).toBe("plus");
    const late = new Date(t0 + 70 * DAY);
    expect(await orderEvents.compareWithStripe(f.m, late)).toMatchObject({ corrected: 1 });
    expect((await profileOf("reader")).subscriptionTier).toBe("free");
  });

  it("leaves on Plus a reader who subscribed at Stripe before orders existed", async () => {
    const f = fakeStripe();
    await seedUser("old", "plus", { stripeCustomerId: "cus_old" });
    await seedUser("comped", "plus", { stripeCustomerId: "cus_comped" });
    const current = f.client.getCurrentSubscription;
    // "comped" was given Plus by an administrator: Stripe has no subscription for them, and the compare leaves them alone.
    f.client.getCurrentSubscription = async (customerId) =>
      customerId === "cus_old" ? current(customerId) : null;
    await orderEvents.compareWithStripe(f.m);
    expect(await db().select().from(schema.orders)).toMatchObject([
      { userId: "old", kind: "plus", status: "paid", stripeSubscriptionId: "sub_plus" },
    ]);
    expect((await profileOf("comped")).subscriptionTier).toBe("plus");
    // So a phone store's event about another subscription of theirs cannot take Plus away.
    await hook(f, event("rc_1", "EXPIRATION", { app_user_id: "old" }));
    expect((await profileOf("old")).subscriptionTier).toBe("plus");
  });

  it("is refused until its secret is set, and refuses a body that is not an event", async () => {
    const f = fakeStripe();
    const res = await f.api.fetch(
      new Request("https://test.local/webhooks/revenuecat", { method: "POST", body: "{}" }),
      env as never,
    );
    expect(res.status).toBe(503);
    // With the secret set, a body that is not an event is refused, never a fault.
    const bad = await f.api.fetch(
      new Request("https://test.local/webhooks/revenuecat", {
        method: "POST",
        headers: { authorization: "rc-secret" },
        body: "not json",
      }),
      { ...env, REVENUECAT_WEBHOOK_SECRET: "rc-secret" } as never,
    );
    expect(bad.status).toBe(422);
  });
});
