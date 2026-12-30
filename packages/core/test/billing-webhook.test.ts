import { describe, expect, it } from "vitest";
import { splitPayment, stripeSettings } from "../src/billing/config";
import {
  interpretStripeEvent,
  pickCurrentSubscription,
  tierForStatus,
} from "../src/billing/webhook";

const event = (type: string, object: Record<string, unknown>, account: string | null = null) =>
  interpretStripeEvent({ id: "evt_1", type, object, account });

describe("tierForStatus", () => {
  it("is plus while active, in trial or owed a payment that can still be made, free once ended", () => {
    for (const status of ["active", "trialing", "past_due", "unpaid"]) {
      expect(tierForStatus(status)).toBe("plus");
    }
    for (const status of ["canceled", "incomplete_expired", "paused"]) {
      expect(tierForStatus(status)).toBe("free");
    }
  });
});

describe("interpretStripeEvent", () => {
  it("lets a leader's account say only that it changed", () => {
    const session = { id: "cs_1", payment_status: "paid", metadata: { order_id: "o_1" } };
    expect(event("checkout.session.completed", session).op).toBe("checkout");
    expect(event("checkout.session.completed", session, "acct_1")).toEqual({ op: "ignore" });
    expect(event("account.updated", { id: "acct_1" }, "acct_1")).toEqual({
      op: "account",
      accountId: "acct_1",
    });
  });

  it("reads a checkout's order from its metadata, paid or expired", () => {
    const session = {
      id: "cs_1",
      metadata: { order_id: "o_1" },
      client_reference_id: "user_1",
      customer: "cus_1",
      payment_intent: "pi_1",
      payment_status: "paid",
    };
    expect(event("checkout.session.completed", session)).toEqual({
      op: "checkout",
      paid: true,
      orderId: "o_1",
      sessionId: "cs_1",
      userId: "user_1",
      customerId: "cus_1",
      subscriptionId: null,
      paymentIntentId: "pi_1",
      taxCents: 0,
    });
    expect(event("checkout.session.expired", session)).toMatchObject({
      op: "checkout",
      paid: false,
      orderId: "o_1",
    });
  });

  it("names the subscription an event is about and nothing else: Stripe is asked for its state", () => {
    for (const type of ["created", "updated", "deleted"])
      expect(
        event(`customer.subscription.${type}`, {
          id: "sub_1",
          customer: "cus_1",
          status: "active",
          metadata: { order_id: "o_1" },
        }),
      ).toEqual({
        op: "subscription",
        subscriptionId: "sub_1",
        customerId: "cus_1",
        orderId: "o_1",
      });
    expect(event("customer.subscription.updated", { customer: "cus_1" }).op).toBe("ignore");
  });

  it("finds an invoice's subscription and order where Stripe now keeps them", () => {
    const invoice = {
      id: "in_1",
      customer: "cus_1",
      amount_paid: 1000,
      parent: {
        type: "subscription_details",
        subscription_details: { subscription: "sub_1", metadata: { order_id: "o_1" } },
      },
    };
    expect(event("invoice.paid", invoice)).toEqual({
      op: "invoice",
      paid: true,
      invoiceId: "in_1",
      orderId: "o_1",
      subscriptionId: "sub_1",
      customerId: "cus_1",
      amountCents: 1000,
      taxCents: 0,
      retried: false,
      paidAt: null,
      period: null,
    });
    // The time it is for is its charged lines', not a credit's, and not the invoice's own period.
    const lines = {
      data: [
        { amount: -400, period: { start: 50, end: 100 } },
        { amount: 1000, period: { start: 100, end: 200 } },
      ],
    };
    expect(
      event("invoice.paid", { ...invoice, lines, period_start: 1, period_end: 100 }),
    ).toMatchObject({ period: { start: 100, end: 200 } });
    const settled = { ...invoice, status_transitions: { paid_at: 1_800_000_000 } };
    expect(event("invoice.paid", settled)).toMatchObject({ paidAt: 1_800_000_000 });
    expect(event("invoice.payment_failed", invoice)).toMatchObject({ paid: false });
    expect(event("invoice.paid", { ...invoice, attempt_count: 3 })).toMatchObject({
      retried: true,
    });
    // One with no subscription is for nothing Foxing sold.
    expect(event("invoice.paid", { id: "in_2", amount_paid: 24000 }).op).toBe("ignore");
  });

  it("reads refunds, disputes and a leader's account, and ignores the rest", () => {
    expect(event("charge.refunded", { payment_intent: "pi_1", amount_refunded: 400 })).toEqual({
      op: "refund",
      paymentIntentId: "pi_1",
      refundedCents: 400,
    });
    expect(event("charge.dispute.created", { id: "dp_1", payment_intent: "pi_1" })).toMatchObject({
      lost: null,
      disputeId: "dp_1",
      amountCents: null,
      refundable: false,
    });
    expect(event("charge.dispute.created", { payment_intent: "pi_1" }).op).toBe("ignore");
    // While the bank is only asking, the charge can still be refunded.
    const inquiry = { id: "dp_1", payment_intent: "pi_1", amount: 900, is_charge_refundable: true };
    expect(
      event("charge.dispute.created", { ...inquiry, status: "warning_needs_response" }),
    ).toMatchObject({ disputeId: "dp_1", amountCents: 900, refundable: true });
    expect(event("charge.dispute.created", { ...inquiry, status: "needs_response" })).toMatchObject(
      { refundable: false },
    );
    const warning = { payment_intent: "pi_1", actionable: true };
    expect(event("radar.early_fraud_warning.created", warning)).toEqual({
      op: "fraud_warning",
      paymentIntentId: "pi_1",
    });
    expect(event("radar.early_fraud_warning.created", { ...warning, actionable: false }).op).toBe(
      "ignore",
    );
    expect(
      event("charge.dispute.closed", { id: "dp_1", payment_intent: "pi_1", status: "lost" }),
    ).toMatchObject({ op: "dispute", lost: true });
    expect(
      event("charge.dispute.closed", { id: "dp_1", payment_intent: "pi_1", status: "won" }),
    ).toMatchObject({ lost: false });
    expect(event("account.updated", { id: "acct_1" }).op).toBe("ignore");
    expect(event("customer.created", {}).op).toBe("ignore");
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

describe("splitPayment", () => {
  it("gives the leader 90% of what is left after the card fee, rounded down, and Foxing the rest", () => {
    expect(splitPayment(1000, 59, true)).toEqual({ leaderCents: 846, feeCents: 95 });
    expect(splitPayment(100, 33, true)).toEqual({ leaderCents: 60, feeCents: 7 });
    expect(splitPayment(1000, 59, false)).toEqual({ leaderCents: 0, feeCents: 941 });
    expect(splitPayment(30, 31, true)).toEqual({ leaderCents: 0, feeCents: 0 });
  });
});

describe("stripeSettings", () => {
  const env = {
    STRIPE_SECRET_KEY: "rk_test",
    STRIPE_WEBHOOK_SECRET: "whsec_main",
    STRIPE_PRICE_MONTHLY: "price_m",
    STRIPE_PRICE_ANNUAL: "price_a",
  };
  it("needs the four Plus settings, and adds the leaders' endpoint secret once it is set", () => {
    expect(stripeSettings({ ...env, STRIPE_PRICE_ANNUAL: "" })).toBeNull();
    expect(stripeSettings(env)).toMatchObject({ webhookSecrets: ["whsec_main"], tax: false });
    expect(stripeSettings({ ...env, STRIPE_TAX: "on" })?.tax).toBe(true);
    expect(
      stripeSettings({ ...env, STRIPE_CONNECT_WEBHOOK_SECRET: "whsec_connect" })?.webhookSecrets,
    ).toEqual(["whsec_main", "whsec_connect"]);
  });
});
