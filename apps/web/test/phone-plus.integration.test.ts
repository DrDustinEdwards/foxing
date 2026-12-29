// Plus bought in a phone app, through its store and RevenueCat.
import { env } from "cloudflare:test";
import { deleteAccount, orderEvents, ordersRepo, schema } from "@foxing/core";
import { beforeEach, describe, expect, it } from "vitest";
import { type Call, type Fake, fakeStripe, post, profileOf } from "./money";
import { callApi, seedUser, DAY, db, json, noMoney, wipe } from "./test-api";

beforeEach(wipe);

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

  it("moves the orders of that store alone, and still hears what the store says late", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    await seedUser("other");
    await hook(f, event("rc_1", "INITIAL_PURCHASE"));
    const play = { store: "PLAY_STORE", original_transaction_id: "play_1" };
    await hook(f, event("rc_2", "INITIAL_PURCHASE", play));
    await hook(f, {
      id: "rc_3",
      type: "TRANSFER",
      environment: "PRODUCTION",
      store: "APP_STORE",
      event_timestamp_ms: t0 + 1,
      transferred_from: ["reader"],
      transferred_to: ["other"],
    });
    const owners = async () =>
      (await db().select().from(schema.orders))
        .map((o) => `${o.provider}:${o.userId}:${o.status}`)
        .sort();
    expect(await owners()).toEqual(["apple:other:paid", "google:reader:paid"]);
    // Dated after the purchase and before the move was heard of.
    await hook(
      f,
      event("rc_4", "EXPIRATION", { app_user_id: "other", event_timestamp_ms: t0 + 2 }),
    );
    expect(await owners()).toEqual([`apple:other:${ordersRepo.CANCELED}`, "google:reader:paid"]);
    // An event with no time of its own is no event.
    const undated = await hook(f, event("rc_5", "RENEWAL", { event_timestamp_ms: "soon" }));
    expect(undated.status).toBe(422);
  });

  it("follows a reader who deleted their account and came back", async () => {
    const f = fakeStripe();
    await seedUser("reader");
    await hook(f, event("rc_1", "INITIAL_PURCHASE"));
    // Deleting the account keeps the order without its buyer; the store goes on charging.
    await deleteAccount(db(), "reader", {}, noMoney(), []);
    expect(await db().select().from(schema.orders)).toMatchObject([{ userId: null }]);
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
