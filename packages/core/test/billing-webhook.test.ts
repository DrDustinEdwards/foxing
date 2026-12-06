import { describe, expect, it } from "vitest";
import { hmacSha256Hex } from "@dustinedwards/site-runtime/encoding";
import { createStripeBilling } from "../src/billing/client";
import {
  interpretStripeEvent,
  pickCurrentSubscription,
  tierForStatus,
} from "../src/billing/webhook";

describe("tierForStatus", () => {
  it("is plus while active, in trial or past due (Stripe is retrying), free once lapsed", () => {
    expect(tierForStatus("active")).toBe("plus");
    expect(tierForStatus("trialing")).toBe("plus");
    expect(tierForStatus("past_due")).toBe("plus");
    for (const status of ["canceled", "unpaid", "incomplete_expired", "paused"]) {
      expect(tierForStatus(status)).toBe("free");
    }
  });
});

describe("interpretStripeEvent", () => {
  it("links the customer and subscription to the user a completed checkout names", () => {
    expect(
      interpretStripeEvent({
        id: "evt_1",
        type: "checkout.session.completed",
        object: { client_reference_id: "user_1", customer: "cus_1", subscription: "sub_1" },
      }),
    ).toEqual({ op: "link", userId: "user_1", customerId: "cus_1", subscriptionId: "sub_1" });
  });

  it("ignores a checkout missing the user reference and unrelated events", () => {
    const checkout = interpretStripeEvent({
      id: "evt_2",
      type: "checkout.session.completed",
      object: { customer: "cus_1" },
    });
    expect(checkout.op).toBe("ignore");
    expect(interpretStripeEvent({ id: "evt_7", type: "customer.created", object: {} }).op).toBe(
      "ignore",
    );
  });

  it("syncs plus from an active subscription and free from a lapsed one", () => {
    const active = interpretStripeEvent({
      id: "evt_3",
      type: "customer.subscription.updated",
      object: { customer: "cus_1", status: "active", current_period_end: 1780000000 },
    });
    expect(active).toMatchObject({
      op: "sync",
      customerId: "cus_1",
      tier: "plus",
      status: "active",
      periodEnd: 1780000000,
    });

    const pastDue = interpretStripeEvent({
      id: "evt_4",
      type: "customer.subscription.updated",
      object: { customer: "cus_1", status: "past_due" },
    });
    expect(pastDue).toMatchObject({
      op: "sync",
      tier: "plus",
      status: "past_due",
      periodEnd: null,
    });
  });

  it("treats subscription.deleted as canceled -> free regardless of the object status", () => {
    const intent = interpretStripeEvent({
      id: "evt_5",
      type: "customer.subscription.deleted",
      object: { customer: "cus_1", status: "active" },
    });
    expect(intent).toMatchObject({ op: "sync", tier: "free", status: "canceled" });
  });

  it("records past_due on invoice.payment_failed without dropping tier", () => {
    const intent = interpretStripeEvent({
      id: "evt_6",
      type: "invoice.payment_failed",
      object: { customer: "cus_1" },
    });
    expect(intent).toEqual({ op: "status", customerId: "cus_1", status: "past_due" });
  });
});

describe("pickCurrentSubscription", () => {
  it("prefers the newest live subscription over a newer ended one", () => {
    const resubscribed = [{ status: "canceled" }, { status: "trialing" }, { status: "canceled" }];
    expect(pickCurrentSubscription(resubscribed)).toEqual({ status: "trialing" });
  });

  it("falls back to the newest when none is live, and to null when there is none", () => {
    const ended = [{ status: "canceled" }, { status: "incomplete_expired" }];
    expect(pickCurrentSubscription(ended)).toEqual({ status: "canceled" });
    expect(pickCurrentSubscription([])).toBeNull();
  });
});

describe("verifyWebhook", () => {
  const secret = "whsec_test";
  const body = JSON.stringify({
    id: "evt_1",
    type: "invoice.payment_failed",
    data: { object: { customer: "cus_1" } },
  });
  const client = createStripeBilling({ secretKey: "sk_test", webhookSecret: secret });
  const header = async (t: number, payload = body) =>
    `t=${t},v1=${await hmacSha256Hex(secret, `${t}.${payload}`)}`;
  const now = () => Math.floor(Date.now() / 1000);

  it("accepts a fresh signed event and rejects a tampered or stale one", async () => {
    expect(await client.verifyWebhook(body, await header(now()))).toEqual({
      id: "evt_1",
      type: "invoice.payment_failed",
      object: { customer: "cus_1" },
    });
    await expect(client.verifyWebhook(body + " ", await header(now()))).rejects.toThrow();
    await expect(client.verifyWebhook(body, await header(now() - 600))).rejects.toThrow();
    await expect(client.verifyWebhook(body, "")).rejects.toThrow();
  });
});
