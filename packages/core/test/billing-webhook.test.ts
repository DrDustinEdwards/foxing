import { afterEach, describe, expect, it, vi } from "vitest";
import { hmacSha256Hex } from "@dustinedwards/site-runtime/encoding";
import { createStripeBilling } from "../src/billing/client";
import { StripeError } from "../src/billing/stripe-call";
import { splitPayment, stripeSettings } from "../src/billing/config";
import {
  interpretStripeEvent,
  pickCurrentSubscription,
  tierForStatus,
} from "../src/billing/webhook";
import { refundableCents } from "../src/domain/refund-rule";
import { CANCELED } from "../src/repositories/orders";

const DAY = 24 * 60 * 60_000;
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

  it("does not take a reused key for Stripe's no", () => {
    expect(
      new StripeError(400, "parameter_invalid", "POST x", "invalid_request_error").refused,
    ).toBe(true);
    // The first request with this key went through, so whatever it made exists.
    expect(new StripeError(400, null, "POST x", "idempotency_error").refused).toBe(false);
    expect(new StripeError(500, null, "POST x").refused).toBe(false);
  });

  it("reads a checkout's order from its metadata, paid or still on its way", () => {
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
    // A bank payment is not paid at "completed"; its own event says so later.
    expect(
      event("checkout.session.completed", { ...session, payment_status: "unpaid" }),
    ).toMatchObject({ paid: false });
    expect(event("checkout.session.async_payment_succeeded", session)).toMatchObject({
      paid: true,
    });
    for (const type of ["checkout.session.expired", "checkout.session.async_payment_failed"])
      expect(event(type, session)).toMatchObject({ op: "checkout", paid: null, orderId: "o_1" });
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
    });
    expect(event("invoice.payment_failed", invoice)).toMatchObject({ paid: false });
    expect(event("invoice.paid", { ...invoice, attempt_count: 3 })).toMatchObject({
      retried: true,
    });
    // A school's invoice carries its order itself and has no subscription.
    expect(
      event("invoice.paid", { id: "in_2", amount_paid: 24000, metadata: { order_id: "o_2" } }),
    ).toMatchObject({ orderId: "o_2", subscriptionId: null, amountCents: 24000 });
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
    expect(event("account.updated", { id: "acct_1" }, "acct_1")).toEqual({
      op: "account",
      accountId: "acct_1",
    });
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

describe("refundableCents", () => {
  const now = Date.UTC(2027, 0, 20);
  const base = {
    by: "buyer" as const,
    order: { kind: "seat", priceKind: "once", status: "paid" },
    payment: { amountCents: 1000, refundedCents: 0, paidAt: new Date(now - 3 * DAY) },
    selfPaced: false,
    clock: { chapters: 10, opened: 1, lastOpenedAt: now - DAY },
    finished: 0,
    now,
  };
  const at = (opened: number) => ({ ...base.clock, opened });

  it("is everything until the second chapter opens, then nothing for the buyer", () => {
    expect(refundableCents(base)).toBe(1000);
    expect(refundableCents({ ...base, clock: at(0) })).toBe(1000);
    expect(refundableCents({ ...base, clock: at(2) })).toBe(0);
  });

  it("is the unopened share, rounded up, when the leader removes a reader or cancels", () => {
    for (const by of ["removed", "canceled"] as const) {
      // Never less than the buyer could have asked for themselves.
      expect(refundableCents({ ...base, by, clock: at(1) })).toBe(1000);
      expect(refundableCents({ ...base, by, clock: at(3) })).toBe(700);
      expect(
        refundableCents({ ...base, by, clock: { chapters: 3, opened: 2, lastOpenedAt: 0 } }),
      ).toBe(334);
      expect(refundableCents({ ...base, by, clock: at(10) })).toBe(0);
      // A read with no chapters yet has opened nothing.
      expect(
        refundableCents({ ...base, by, clock: { chapters: 0, opened: 0, lastOpenedAt: null } }),
      ).toBe(1000);
    }
    // What was already given back comes off.
    const payment = { ...base.payment, refundedCents: 500 };
    expect(refundableCents({ ...base, by: "removed", clock: at(3), payment })).toBe(200);
  });

  it("is whatever is left when the leader gives it", () => {
    const payment = { ...base.payment, refundedCents: 250 };
    expect(refundableCents({ ...base, by: "leader", clock: at(9), payment })).toBe(750);
  });

  it("is seven days and one finished chapter for a self-paced read", () => {
    const selfPaced = { ...base, selfPaced: true, clock: at(10) };
    expect(refundableCents({ ...selfPaced, finished: 1 })).toBe(1000);
    expect(refundableCents({ ...selfPaced, finished: 2 })).toBe(0);
    const old = { ...base.payment, paidAt: new Date(now - 8 * DAY) };
    expect(refundableCents({ ...selfPaced, payment: old })).toBe(0);
  });

  it("is the month just paid for a monthly seat, if no chapter has opened in it", () => {
    const monthly = { ...base, order: { ...base.order, priceKind: "monthly" }, clock: at(6) };
    expect(refundableCents(monthly)).toBe(0);
    expect(refundableCents({ ...monthly, clock: { ...at(6), lastOpenedAt: now - 5 * DAY } })).toBe(
      1000,
    );
  });

  it("is nothing for Plus, an unpaid order or one already ended", () => {
    expect(refundableCents({ ...base, order: { ...base.order, kind: "plus" } })).toBe(0);
    expect(refundableCents({ ...base, payment: null })).toBe(0);
    for (const status of ["pending", "refunded", CANCELED, "expired", "disputed"])
      expect(refundableCents({ ...base, by: "leader", order: { ...base.order, status } })).toBe(0);
  });
});

describe("refundableCents for a club's money", () => {
  const now = Date.UTC(2027, 0, 20);
  const dues = {
    by: "buyer" as const,
    order: {
      kind: "seat",
      priceKind: "yearly",
      status: "paid",
      periodEnd: new Date(now + 265 * DAY),
    },
    payment: { amountCents: 3650, refundedCents: 0, paidAt: new Date(now - 100 * DAY) },
    selfPaced: false,
    clock: { chapters: 0, opened: 0, lastOpenedAt: null },
    finished: 0,
    now,
    dues: true,
  };
  const fresh = { ...dues, payment: { ...dues.payment, paidAt: new Date(now - 6 * DAY) } };

  it("gives dues back in full for seven days, then only the unused time when the leader ends it", () => {
    expect(refundableCents(fresh)).toBe(3650);
    expect(refundableCents(dues)).toBe(0);
    for (const by of ["removed", "canceled"] as const)
      expect(refundableCents({ ...dues, by })).toBe(2650);
    expect(refundableCents({ ...dues, by: "leader" })).toBe(3650);
    // Counted in whole days: asked again an hour later, the same amount, so Stripe sees the same refund and not a second one.
    const later = { ...dues, by: "removed" as const, now: now + 60 * 60_000 };
    expect(refundableCents(later)).toBe(refundableCents({ ...later, now: now + 2 * 60 * 60_000 }));
    // Dues paid once have no time left to count.
    const once = { ...dues, order: { ...dues.order, priceKind: "once", periodEnd: null } };
    expect(refundableCents({ ...once, by: "removed" })).toBe(0);
  });

  it("gives a ticket or a share back until the meeting begins, and a donation only from the leader", () => {
    const ticket = {
      ...dues,
      dues: false,
      order: { kind: "ticket", priceKind: "once", status: "paid" },
    };
    expect(refundableCents({ ...ticket, meetingAt: now + DAY })).toBe(3650);
    expect(refundableCents({ ...ticket, by: "canceled", meetingAt: now + DAY })).toBe(3650);
    expect(refundableCents({ ...ticket, meetingAt: now - DAY })).toBe(0);
    // A meeting called off never begins: its tickets go back whenever they are found. One that is gone gives nothing.
    expect(refundableCents({ ...ticket, meetingAt: Infinity })).toBe(3650);
    expect(refundableCents({ ...ticket, meetingAt: null })).toBe(0);
    const give = { ...dues, order: { kind: "give", priceKind: "once", status: "paid" } };
    expect(refundableCents({ ...give, by: "canceled" })).toBe(0);
    expect(refundableCents({ ...give, by: "leader" })).toBe(3650);
  });

  it("gives a gift back in full until someone claims it, and then counts its year from the claim", () => {
    const gift = { ...dues, order: { ...dues.order, kind: "gift", forUserId: null } };
    expect(refundableCents(gift)).toBe(3650);
    // Paid 100 days ago and claimed today: the year it pays for ends 365 days from now.
    const claimed = { ...gift.order, forUserId: "bob", periodEnd: new Date(now + 365 * DAY) };
    // Its buyer cannot take a claimed seat back.
    expect(refundableCents({ ...gift, order: claimed })).toBe(0);
    expect(refundableCents({ ...gift, by: "removed", order: claimed })).toBe(3650);
    const used = { ...claimed, periodEnd: new Date(now + 265 * DAY) };
    expect(refundableCents({ ...gift, by: "removed", order: used })).toBe(2650);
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

describe("the Stripe client", () => {
  const config = {
    secretKey: "rk_test",
    webhookSecrets: ["whsec_main", "whsec_connect"],
    prices: { monthly: "price_m", annual: "price_a" },
    tax: false,
  };
  const client = createStripeBilling(config);
  afterEach(() => vi.unstubAllGlobals());

  /** Answers every request with `answers` in turn and records what was sent. */
  function stripe(...answers: { status?: number; body: unknown }[]) {
    const sent: { method: string; url: string; headers: Record<string, string>; body: string }[] =
      [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const body =
        init.body instanceof URLSearchParams ? init.body.toString() : String(init.body ?? "");
      sent.push({
        method: init.method ?? "GET",
        url,
        headers: init.headers as Record<string, string>,
        body: decodeURIComponent(body),
      });
      const answer = answers[Math.min(sent.length, answers.length) - 1];
      return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
    });
    return sent;
  }

  it("verifies each endpoint's events with that endpoint's secret only", async () => {
    const body = JSON.stringify({
      id: "evt_1",
      type: "account.updated",
      account: "acct_1",
      data: { object: { id: "acct_1" } },
    });
    const header = async (secret: string, t: number, payload = body) =>
      `t=${t},v1=${await hmacSha256Hex(secret, `${t}.${payload}`)}`;
    const now = Math.floor(Date.now() / 1000);
    // An event about a leader's account comes from the connected accounts' endpoint.
    expect(await client.verifyWebhook(body, await header("whsec_connect", now))).toEqual({
      id: "evt_1",
      type: "account.updated",
      object: { id: "acct_1" },
      account: "acct_1",
    });
    await expect(client.verifyWebhook(body, await header("whsec_main", now))).rejects.toThrow();
    // Foxing's own events come from Foxing's endpoint: the connected accounts' secret cannot say an order was paid.
    const own = JSON.stringify({
      id: "evt_2",
      type: "checkout.session.completed",
      data: { object: { id: "cs_1" } },
    });
    expect(await client.verifyWebhook(own, await header("whsec_main", now, own))).toMatchObject({
      id: "evt_2",
      account: null,
    });
    await expect(
      client.verifyWebhook(own, await header("whsec_connect", now, own)),
    ).rejects.toThrow();
    await expect(client.verifyWebhook(body, await header("whsec_other", now))).rejects.toThrow();
    await expect(
      client.verifyWebhook(body + " ", await header("whsec_connect", now)),
    ).rejects.toThrow();
    await expect(
      client.verifyWebhook(body, await header("whsec_connect", now - 600)),
    ).rejects.toThrow();
    await expect(client.verifyWebhook(body, "")).rejects.toThrow();
  });

  const line = {
    name: "Seat in Emma",
    taxCode: "txcd_1",
    amountCents: 1000,
    currency: "usd",
    monthly: false,
  };
  const session = {
    orderId: "o_1",
    quantity: 1,
    trialDays: null,
    customerEmail: "reader@example.com",
    clientReferenceId: "user_1",
    existingCustomerId: null,
    successUrl: "https://foxing.app/ok",
    cancelUrl: "https://foxing.app/back",
    idempotencyKey: "checkout:o_1",
    expiresAt: 1_900_000_000,
  };

  it("opens a one-time seat checkout that carries the order on the session and its payment", async () => {
    const sent = stripe({ body: { id: "cs_1", url: "https://checkout.stripe.com/c/1" } });
    expect(await client.createCheckoutSession({ ...session, line })).toEqual({
      id: "cs_1",
      url: "https://checkout.stripe.com/c/1",
    });
    expect(sent[0]).toMatchObject({
      method: "POST",
      url: "https://api.stripe.com/v1/checkout/sessions",
      headers: {
        authorization: "Bearer rk_test",
        "stripe-version": "2026-11-18.endive",
        "idempotency-key": "checkout:o_1",
      },
    });
    const fields = new URLSearchParams(sent[0].body);
    expect(Object.fromEntries(fields)).toMatchObject({
      mode: "payment",
      "allowed_payment_method_types[0]": "card",
      "line_items[0][price_data][unit_amount]": "1000",
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][product_data][name]": "Seat in Emma",
      "line_items[0][quantity]": "1",
      "metadata[order_id]": "o_1",
      "payment_intent_data[metadata][order_id]": "o_1",
      customer_creation: "always",
      customer_email: "reader@example.com",
      client_reference_id: "user_1",
      expires_at: "1900000000",
    });
    expect(fields.has("line_items[0][price_data][recurring][interval]")).toBe(false);
  });

  it("opens a subscription checkout for a monthly seat and for Plus, with the trial only when given", async () => {
    const sent = stripe({ body: { id: "cs_1", url: "https://checkout.stripe.com/c/1" } });
    const monthly = { ...line, monthly: true };
    await client.createCheckoutSession({ ...session, line: monthly, existingCustomerId: "cus_1" });
    await client.createCheckoutSession({ ...session, line: { priceId: "price_m" }, trialDays: 7 });
    const [seat, plus] = sent.map((s) => Object.fromEntries(new URLSearchParams(s.body)));
    expect(seat).toMatchObject({
      mode: "subscription",
      "line_items[0][price_data][recurring][interval]": "month",
      "subscription_data[metadata][order_id]": "o_1",
      customer: "cus_1",
    });
    expect(seat).not.toHaveProperty("customer_email");
    expect(seat).not.toHaveProperty("subscription_data[trial_period_days]");
    expect(plus).toMatchObject({
      mode: "subscription",
      "line_items[0][price]": "price_m",
      "subscription_data[trial_period_days]": "7",
    });
  });

  it("reads a payment's card fee from its charge, null until Stripe has written it", async () => {
    const charge = { id: "ch_1", amount: 1000, amount_refunded: 0, transfer_group: "group_pi_1" };
    const sent = stripe(
      { body: { latest_charge: { ...charge, balance_transaction: { fee: 59 } } } },
      { body: { latest_charge: { ...charge, balance_transaction: null } } },
    );
    expect(await client.getPayment("pi_1")).toEqual({
      chargeId: "ch_1",
      amountCents: 1000,
      cardFeeCents: 59,
      refundedCents: 0,
      transferGroup: "group_pi_1",
      orderId: null,
    });
    expect(sent[0].url).toBe(
      "https://api.stripe.com/v1/payment_intents/pi_1?expand%5B0%5D=latest_charge.balance_transaction",
    );
    expect((await client.getPayment("pi_1")).cardFeeCents).toBeNull();
  });

  it("ties a leader's transfer to its charge, and says when Stripe will not take one back", async () => {
    const sent = stripe(
      { body: { id: "tr_1" } },
      { body: { data: [{ id: "tr_1" }] } },
      { body: { id: "trr_1" } },
      { status: 400, body: { error: { code: "balance_insufficient" } } },
      { status: 400, body: { error: { code: "transfers_not_allowed" } } },
      { status: 500, body: {} },
      { body: { id: "tr_1", amount_reversed: 200, destination: "acct_1", currency: "usd" } },
      { body: { id: "in_1", status: "void" } },
      { status: 400, body: { error: { code: "invoice_not_editable" } } },
    );
    const share = {
      group: null as string | null,
      accountId: "acct_1",
      amountCents: 799,
      currency: "usd",
      chargeId: "ch_1",
      orderId: "o_1",
      idempotencyKey: "transfer:p_1",
    };
    // A charge with no transfer yet has no group to look in.
    expect(await client.createTransfer(share)).toEqual({ id: "tr_1" });
    expect(Object.fromEntries(new URLSearchParams(sent[0].body))).toEqual({
      amount: "799",
      currency: "usd",
      destination: "acct_1",
      source_transaction: "ch_1",
      "metadata[order_id]": "o_1",
    });
    // Asked again after Stripe has forgotten the key: the charge's transfer is found in the group Stripe gave it, and none is made.
    share.group = "group_pi_1";
    expect(await client.createTransfer(share)).toEqual({ id: "tr_1" });
    expect(sent).toHaveLength(2);
    expect(sent[1].url).toBe(
      "https://api.stripe.com/v1/transfers?transfer_group=group_pi_1&destination=acct_1&limit=1",
    );
    const back = { transferId: "tr_1", amountCents: 200, idempotencyKey: "reversal:p_1:200" };
    expect(await client.reverseTransfer(back)).toBe(true);
    expect(sent[2]).toMatchObject({
      url: "https://api.stripe.com/v1/transfers/tr_1/reversals",
      body: "amount=200",
    });
    expect(await client.reverseTransfer(back)).toBe(false);
    // Only a balance too small is "will not give it back". Any other no, and Stripe being down, fail: the next run asks again.
    await expect(client.reverseTransfer(back)).rejects.toThrow();
    await expect(client.reverseTransfer(back)).rejects.toThrow();
    expect(await client.getTransfer("tr_1")).toEqual({
      reversedCents: 200,
      accountId: "acct_1",
      currency: "usd",
    });
    expect(sent[6]).toMatchObject({
      method: "GET",
      url: "https://api.stripe.com/v1/transfers/tr_1",
    });
    await client.voidInvoice("in_1");
    expect(sent[7]).toMatchObject({ url: "https://api.stripe.com/v1/invoices/in_1/void" });
    // An invoice already paid or void is left as it is.
    await client.voidInvoice("in_1");
  });

  it("makes a leader's account that only receives transfers and is paid out when Foxing says", async () => {
    const sent = stripe({ body: { id: "acct_1" } }, { body: {} });
    expect(
      await client.createLeaderAccount({
        email: "leader@example.com",
        name: "Leader",
        idempotencyKey: "leader:user_1",
      }),
    ).toEqual({ accountId: "acct_1" });
    expect(sent[0]).toMatchObject({
      url: "https://api.stripe.com/v2/core/accounts",
      headers: { "content-type": "application/json", "idempotency-key": "leader:user_1" },
    });
    const made = JSON.parse(sent[0].body);
    expect(made).toMatchObject({ contact_email: "leader@example.com", dashboard: "express" });
    expect(made.identity.country).toBe("us");
    // Foxing pays Stripe's fees and covers losses; the leader only receives.
    expect(Object.values(made.defaults.responsibilities)).toEqual(["application", "application"]);
    expect(
      made.configuration.recipient.capabilities.stripe_balance.stripe_transfers.requested,
    ).toBe(true);
    expect(sent[1].headers).toMatchObject({ "stripe-account": "acct_1" });
    expect(sent[1].body).toContain("[schedule][interval]=manual");
  });

  it("reads a leader's account as ready only when transfers and payouts are both active", async () => {
    const account = (transfers: string, payouts: string) => ({
      body: {
        identity: { country: "us" },
        defaults: { currency: "usd" },
        configuration: {
          recipient: {
            capabilities: {
              stripe_balance: {
                stripe_transfers: { status: transfers },
                payouts: { status: payouts },
              },
            },
          },
        },
      },
    });
    stripe(account("active", "active"), account("active", "restricted"), { body: {} });
    expect(await client.getLeaderAccount("acct_1")).toEqual({
      transfersActive: true,
      payoutsEnabled: true,
      restricted: false,
      country: "US",
      currency: "usd",
    });
    expect(await client.getLeaderAccount("acct_1")).toMatchObject({
      payoutsEnabled: false,
      restricted: true,
    });
    expect(await client.getLeaderAccount("acct_1")).toMatchObject({
      transfersActive: false,
      payoutsEnabled: false,
      country: null,
    });
  });

  it("pays a leader out from their own balance", async () => {
    const sent = stripe(
      {
        body: {
          available: [{ amount: 6000, currency: "usd" }],
          pending: [{ amount: 799, currency: "usd" }],
        },
      },
      { body: {} },
    );
    expect(await client.getLeaderBalance("acct_1", "usd")).toEqual({
      availableCents: 6000,
      pendingCents: 799,
    });
    await client.createLeaderPayout({
      accountId: "acct_1",
      amountCents: 6000,
      currency: "usd",
      idempotencyKey: "payout:acct_1:2027-02",
    });
    expect(sent[1]).toMatchObject({
      url: "https://api.stripe.com/v1/payouts",
      body: "amount=6000&currency=usd",
      headers: { "stripe-account": "acct_1", "idempotency-key": "payout:acct_1:2027-02" },
    });
  });

  it("names the Plus plan of a subscription, and leaves a seat's without one", async () => {
    const sub = (price: string) => ({
      body: {
        id: "sub_1",
        status: "active",
        customer: "cus_1",
        metadata: { order_id: "o_1" },
        items: { data: [{ current_period_end: 1_900_000_000, price: { id: price } }] },
      },
    });
    stripe(sub("price_a"), sub("price_other"));
    expect(await client.getSubscription("sub_1")).toEqual({
      id: "sub_1",
      status: "active",
      currentPeriodEnd: 1_900_000_000,
      customerId: "cus_1",
      cancelAtPeriodEnd: false,
      orderId: "o_1",
      plusPlan: "annual",
    });
    expect((await client.getSubscription("sub_1")).plusPlan).toBeNull();
  });

  it("treats a subscription Stripe has already ended as stopped", async () => {
    const sent = stripe(
      { status: 404, body: { error: { code: "resource_missing" } } },
      { body: {} },
    );
    await client.endSubscription("sub_1", "now");
    await client.endSubscription("sub_1", "period_end");
    expect(sent.map((s) => [s.method, s.body])).toEqual([
      ["DELETE", ""],
      ["GET", ""],
      ["POST", "cancel_at_period_end=true"],
    ]);
    // A key that may not stop it is a failure to report, not a subscription already gone.
    stripe({ status: 403, body: { error: { code: "permission_error" } } });
    await expect(client.endSubscription("sub_1", "now")).rejects.toThrow();
  });

  const paths = (sent: { method: string; url: string }[]) =>
    sent.map((s) => `${s.method} ${s.url.replace("https://api.stripe.com/v1/", "")}`);

  it("ends a subscription first, then cancels what it still owes", async () => {
    const sent = stripe(
      { body: {} },
      { body: { data: [{ id: "in_1" }, { id: "in_2" }] } },
      { body: {} },
    );
    await client.endSubscription("sub_1", "now");
    expect(paths(sent)).toEqual([
      "DELETE subscriptions/sub_1",
      "GET invoices?subscription=sub_1&status=open&limit=100",
      "POST invoices/in_1/void",
      "POST invoices/in_2/void",
    ]);
  });

  it("says a subscription has been paid only when money came in, not for a trial's free invoice", async () => {
    const sent = stripe({ body: { data: [{ id: "in_1", amount_paid: 0 }] } });
    expect(await client.hasPaid("sub_1")).toBe(false);
    expect(paths(sent)).toEqual(["GET invoices?subscription=sub_1&status=paid&limit=100"]);
    stripe({
      body: {
        data: [
          { id: "in_1", amount_paid: 0 },
          { id: "in_2", amount_paid: 799 },
        ],
      },
    });
    expect(await client.hasPaid("sub_1")).toBe(true);
  });

  it("opens the portal on its new-card step only when asked, and pays what is owed with the saved card", async () => {
    const portal = stripe({ body: { url: "https://stripe.test/portal" } });
    const args = { customerId: "cus_1", returnUrl: "https://foxing.app/settings" };
    await client.createPortalSession(args);
    // Leaving without saving a card comes back to the plain page.
    await client.createPortalSession({
      customerId: "cus_1",
      returnUrl: "https://foxing.app/settings?billing=card",
      updateCard: true,
    });
    expect(portal[0].body).toBe("customer=cus_1&return_url=https://foxing.app/settings");
    expect(portal[1].body).toBe(
      "customer=cus_1&return_url=https://foxing.app/settings&flow_data[type]=payment_method_update" +
        "&flow_data[after_completion][type]=redirect" +
        "&flow_data[after_completion][redirect][return_url]=https://foxing.app/settings?billing=card",
    );

    const sent = stripe(
      { body: { invoice_settings: { default_payment_method: "pm_new" } } },
      { body: {} },
      { body: { data: [{ id: "in_1" }, { id: "in_2" }] } },
      // Each is marked, then paid.
      { body: {} },
      { body: {} },
      { body: {} },
      // The new card is refused for the second: it stays open, and Stripe's event says so.
      { status: 402, body: { error: { code: "card_declined" } } },
    );
    expect(await client.payWhatIsDue("cus_1", ["sub_1"])).toEqual({ paid: 1, owed: 1 });
    expect(paths(sent)).toEqual([
      "GET customers/cus_1",
      "POST subscriptions/sub_1",
      "GET invoices?subscription=sub_1&status=open&limit=100",
      "POST invoices/in_1",
      "POST invoices/in_1/pay",
      "POST invoices/in_2",
      "POST invoices/in_2/pay",
    ]);
    expect(sent[1].body).toBe("default_payment_method=pm_new");
    expect(sent[3].body).toBe("metadata[recovered]=1");
    expect(sent[4].body).toBe("payment_method=pm_new");
    // No card was saved: nothing is tried, and what is open is still owed.
    const none = stripe(
      { body: { invoice_settings: { default_payment_method: null } } },
      { body: { data: [{ id: "in_1" }] } },
    );
    expect(await client.payWhatIsDue("cus_1", ["sub_1"])).toEqual({ paid: 0, owed: 1 });
    expect(paths(none)).toEqual([
      "GET customers/cus_1",
      "GET invoices?subscription=sub_1&status=open&limit=100",
    ]);
    // A subscription that has just ended does not keep the next from being paid.
    const two = stripe(
      { body: { invoice_settings: { default_payment_method: "pm_new" } } },
      { status: 404, body: { error: { code: "resource_missing" } } },
      { body: { data: [] } },
      { body: {} },
      { body: { data: [{ id: "in_9" }] } },
      { body: {} },
    );
    expect(await client.payWhatIsDue("cus_1", ["sub_gone", "sub_2"])).toEqual({ paid: 1, owed: 0 });
    expect(paths(two).at(-1)).toBe("POST invoices/in_9/pay");
  });

  it("accepts a dispute and removes a customer, and takes one already closed or gone as done", async () => {
    const sent = stripe({ body: {} });
    await client.closeDispute("dp_1");
    await client.deleteCustomer("cus_1");
    expect(paths(sent)).toEqual(["POST disputes/dp_1/close", "DELETE customers/cus_1"]);
    stripe({ status: 404, body: { error: { code: "resource_missing" } } });
    await client.closeDispute("dp_1");
    await client.deleteCustomer("cus_1");
    stripe({ status: 403, body: { error: { code: "permission_error" } } });
    await expect(client.deleteCustomer("cus_1")).rejects.toThrow();
  });
});
