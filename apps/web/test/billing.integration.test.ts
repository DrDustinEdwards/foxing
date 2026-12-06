import { env } from "cloudflare:test";
import { type BillingClient, createDb, schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { testApi } from "./test-api";

type BillingEventLite = Awaited<ReturnType<BillingClient["verifyWebhook"]>>;

/** Customer ids the webhook asked for the current subscription of. */
const asked: string[] = [];
/** What each checkout session was asked with. */
const sessions: { key: string; trial: boolean; expiresAt: number }[] = [];

function stubBilling(
  event?: BillingEventLite,
  current?: Awaited<ReturnType<BillingClient["getCurrentSubscription"]>>,
): {
  client: BillingClient;
  prices: { monthly: string; annual: string };
} {
  return {
    prices: { monthly: "price_monthly", annual: "price_annual" },
    client: {
      async createCheckoutSession(a) {
        sessions.push({ key: a.idempotencyKey, trial: a.trial, expiresAt: a.expiresAt });
        return { url: "https://stub.stripe/checkout" };
      },
      async createPortalSession() {
        return { url: "https://stub.stripe/portal" };
      },
      async verifyWebhook() {
        if (!event) throw new Error("no event configured");
        return event;
      },
      async getSubscription() {
        return { status: "active", currentPeriodEnd: 1780000000, customerId: "cus_1" };
      },
      async getCurrentSubscription(customerId: string) {
        asked.push(customerId);
        return current === undefined
          ? { status: "active", currentPeriodEnd: 1780000000, customerId }
          : current;
      },
    },
  };
}

function apiWith(billing: ReturnType<typeof stubBilling>) {
  return testApi({
    resolveBilling: () => billing,
  });
}

const postWebhook = (api: ReturnType<typeof apiWith>) =>
  api.fetch(
    new Request("https://test.local/webhooks/stripe", {
      method: "POST",
      headers: { "stripe-signature": "test" },
      body: "{}",
    }),
    env as never,
  );

async function seedProfile(id: string, values: Partial<typeof schema.profiles.$inferInsert> = {}) {
  const db = createDb(env.DB);
  await db.insert(schema.user).values({
    id,
    name: "Test",
    email: `${id}@example.com`,
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  await db.insert(schema.profiles).values({
    id,
    username: id,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...values,
  });
}

async function tierOf(id: string): Promise<string> {
  const db = createDb(env.DB);
  const rows = await db.select().from(schema.profiles).where(eq(schema.profiles.id, id));
  return rows[0]?.subscriptionTier ?? "missing";
}

describe("billing API (web -> api -> core -> D1)", () => {
  beforeEach(async () => {
    const db = createDb(env.DB);
    await db.delete(schema.billingEvents);
    await db.delete(schema.profiles);
    await db.delete(schema.user);
  });

  it("checkout returns a Stripe URL for a signed-in user", async () => {
    await seedProfile("u_checkout");
    const api = apiWith(stubBilling());
    const res = await api.fetch(
      new Request("https://test.local/billing/checkout", {
        method: "POST",
        headers: { "x-test-user": "u_checkout", "content-type": "application/json" },
        body: JSON.stringify({ plan: "annual" }),
      }),
      env as never,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { url: string };
    expect(body.url).toBe("https://stub.stripe/checkout");
    // A second subscription on the same customer would bill twice.
    await seedProfile("u_plus_checkout", { subscriptionTier: "plus" });
    const again = await api.fetch(
      new Request("https://test.local/billing/checkout", {
        method: "POST",
        headers: { "x-test-user": "u_plus_checkout", "content-type": "application/json" },
        body: JSON.stringify({ plan: "annual" }),
      }),
      env as never,
    );
    expect(again.status).toBe(409);
  });

  const checkout = (api: ReturnType<typeof apiWith>, user: string) =>
    api.fetch(
      new Request("https://test.local/billing/checkout", {
        method: "POST",
        headers: { "x-test-user": user, "content-type": "application/json" },
        body: JSON.stringify({ plan: "monthly" }),
      }),
      env as never,
    );

  it("a second checkout while the first is open is refused, with one trial and an idempotency key", async () => {
    sessions.length = 0;
    await seedProfile("u_double");
    const api = apiWith(stubBilling());
    const [a, b] = await Promise.all([checkout(api, "u_double"), checkout(api, "u_double")]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ trial: true });
    expect(sessions[0].key).toMatch(/^checkout:u_double:\d+$/);
    expect(sessions[0].expiresAt).toBeGreaterThan(Date.now() / 1000);
    // Once the window has passed the slot is free again.
    await createDb(env.DB)
      .update(schema.profiles)
      .set({ checkoutStartedAt: new Date(Date.now() - 31 * 60_000) })
      .where(eq(schema.profiles.id, "u_double"));
    expect((await checkout(api, "u_double")).status).toBe(200);
  });

  it("a failed Stripe call gives the checkout slot back", async () => {
    await seedProfile("u_fail");
    const failing = stubBilling();
    failing.client.createCheckoutSession = async () => {
      throw new Error("Stripe is down");
    };
    expect((await checkout(apiWith(failing), "u_fail")).status).toBe(500);
    expect((await checkout(apiWith(stubBilling()), "u_fail")).status).toBe(200);
  });

  it("a second customer from a checkout that completed anyway does not replace the first", async () => {
    await seedProfile("u_two", { subscriptionTier: "plus", stripeCustomerId: "cus_first" });
    const event: BillingEventLite = {
      id: "evt_second_customer",
      type: "checkout.session.completed",
      object: { client_reference_id: "u_two", customer: "cus_second", subscription: "sub_x" },
    };
    expect((await postWebhook(apiWith(stubBilling(event)))).status).toBe(200);
    const [row] = await createDb(env.DB)
      .select()
      .from(schema.profiles)
      .where(eq(schema.profiles.id, "u_two"));
    expect(row.stripeCustomerId).toBe("cus_first");
  });

  it("checkout requires a session", async () => {
    const api = apiWith(stubBilling());
    const res = await api.fetch(
      new Request("https://test.local/billing/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ plan: "monthly" }),
      }),
      env as never,
    );
    expect(res.status).toBe(401);
  });

  it("a checkout.session.completed webhook flips the tier to plus in D1", async () => {
    await seedProfile("u_web", { subscriptionTier: "free" });
    const event: BillingEventLite = {
      id: "evt_link_1",
      type: "checkout.session.completed",
      object: { client_reference_id: "u_web", customer: "cus_1", subscription: "sub_1" },
    };
    const api = apiWith(stubBilling(event));
    const res = await postWebhook(api);
    expect(res.status).toBe(200);
    expect(await tierOf("u_web")).toBe("plus");
  });

  it("is idempotent: the same event id twice makes one change", async () => {
    await seedProfile("u_idem", { subscriptionTier: "free" });
    const event: BillingEventLite = {
      id: "evt_dup",
      type: "checkout.session.completed",
      object: { client_reference_id: "u_idem", customer: "cus_2", subscription: "sub_2" },
    };
    const api = apiWith(stubBilling(event));
    const post = () => postWebhook(api);

    const first = await post();
    expect(first.status).toBe(200);
    expect(await tierOf("u_idem")).toBe("plus");

    // Flip back to free, so a re-applied replay would show.
    const db = createDb(env.DB);
    await db
      .update(schema.profiles)
      .set({ subscriptionTier: "free" })
      .where(eq(schema.profiles.id, "u_idem"));

    const second = await post();
    const body = (await second.json()) as { duplicate?: boolean };
    expect(body.duplicate).toBe(true);
    expect(await tierOf("u_idem")).toBe("free");
  });

  it("a subscription.deleted webhook drops the tier to free", async () => {
    await seedProfile("u_cancel", { subscriptionTier: "plus", stripeCustomerId: "cus_9" });
    const event: BillingEventLite = {
      id: "evt_cancel_1",
      type: "customer.subscription.deleted",
      object: { customer: "cus_9", status: "active" },
    };
    // The event is a late one saying active; the customer's current state is no subscription.
    const api = apiWith(stubBilling(event, null));
    const res = await postWebhook(api);
    expect(res.status).toBe(200);
    expect(await tierOf("u_cancel")).toBe("free");
    expect(asked).toContain("cus_9");
  });
});
