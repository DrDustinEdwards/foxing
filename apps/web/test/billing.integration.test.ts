// Plus, on the web through Stripe and on a phone through its store.
import { env } from "cloudflare:test";
import { ordersRepo, schema } from "@foxing/core";
import { describe, expect, it } from "vitest";
import {
  type Call,
  type Fake,
  DAY,
  db,
  fakeStripe,
  json,
  orderOf,
  paid,
  post,
  profileOf,
  seedRead,
} from "./money";
import { callApi, seedUser } from "./test-api";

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

  it("frees the claim when Stripe will not open a session", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    f.set.failCheckout = true;
    expect((await post(f, "/billing/checkout", "reader", { plan: "monthly" })).status).toBe(500);
    f.set.failCheckout = false;
    expect((await post(f, "/billing/checkout", "reader", { plan: "monthly" })).status).toBe(200);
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
    await seedUser("reader", "free", { stripeCustomerId: "cus_first" });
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
    await seedRead("r1", { priceKind: "monthly" });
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

    // Stripe refusing to stop one does not keep the account: it is logged, and the deletion goes on.
    await seedUser("other", "plus", { stripeCustomerId: "cus_2" });
    f.client.endSubscription = async () => {
      throw new Error("Stripe said no");
    };
    const gone = await callApi(f.api, "/account", { method: "DELETE", user: "other", body: {} });
    expect(gone.status).toBe(204);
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

  it("is refused until its secret is set", async () => {
    const f = fakeStripe();
    const res = await f.api.fetch(
      new Request("https://test.local/webhooks/revenuecat", { method: "POST", body: "{}" }),
      env as never,
    );
    expect(res.status).toBe(503);
  });
});
