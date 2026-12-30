import { hmacSha256Hex } from "@dustinedwards/site-runtime/encoding";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStripeBilling, notConfiguredBilling } from "../src/billing/client";
import { StripeError } from "../src/billing/stripe-call";

describe("the Stripe client", () => {
  it("does not take a reused key for Stripe's no", () => {
    expect(
      new StripeError(400, "parameter_invalid", "POST x", "invalid_request_error").refused,
    ).toBe(true);
    // The first request with this key went through, so whatever it made exists.
    expect(new StripeError(400, null, "POST x", "idempotency_error").refused).toBe(false);
    expect(new StripeError(500, null, "POST x").refused).toBe(false);
  });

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
    interval: null,
  };
  const session = {
    orderId: "o_1",
    customerEmail: "reader@example.com",
    clientReferenceId: "user_1",
    existingCustomerId: null,
    successUrl: "https://foxing.app/ok",
    cancelUrl: "https://foxing.app/back",
    refunds: "You can get your money back for 7 days.",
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
      "custom_text[submit][message]":
        "By paying you agree to the terms at foxing.app/terms. You can get your money back for 7 days.",
    });
    expect(fields.has("line_items[0][price_data][recurring][interval]")).toBe(false);
  });

  it("opens a subscription checkout for a monthly seat and for Plus, with no free trial", async () => {
    const sent = stripe({ body: { id: "cs_1", url: "https://checkout.stripe.com/c/1" } });
    const monthly = { ...line, interval: "month" as const };
    await client.createCheckoutSession({ ...session, line: monthly, existingCustomerId: "cus_1" });
    await client.createCheckoutSession({
      ...session,
      line: { priceId: "price_m", amountCents: 799 },
    });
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
    });
    expect(plus).not.toHaveProperty("subscription_data[trial_period_days]");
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
      endedAt: null,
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
      // Refused and read again: already paid, so it is left as it is.
      { status: 400, body: { error: { code: "invoice_not_editable" } } },
      { body: { status: "paid" } },
      { body: {} },
    );
    await client.endSubscription("sub_1", "now");
    expect(paths(sent)).toEqual([
      "DELETE subscriptions/sub_1",
      "GET invoices?subscription=sub_1&status=open&limit=100",
      "POST invoices/in_1/void",
      "GET invoices/in_1",
      "POST invoices/in_2/void",
    ]);
  });

  it("takes a refusal for done only when Stripe says the thing is over", async () => {
    const no = { status: 400, body: { error: { type: "invalid_request_error" } } };
    const asks = [
      [
        "subscriptions/x_1",
        "active",
        "canceled",
        () => client.endSubscription("x_1", "period_end"),
      ],
      ["checkout/sessions/x_1", "open", "complete", () => client.expireCheckoutSession("x_1")],
      ["disputes/x_1", "needs_response", "lost", () => client.closeDispute("x_1")],
    ] as const;
    for (const [path, live, over, ask] of asks) {
      const sent = stripe(no, { body: { status: over } });
      await ask();
      expect(paths(sent)[1]).toBe(`GET ${path}`);
      stripe(no, { body: { status: live } });
      await expect(ask(), path).rejects.toThrow("answered 400");
    }
  });

  it("makes a customer with the caller's key", async () => {
    const sent = stripe({ body: { id: "cus_9" } });
    const args = { userId: "u_1", email: "a@b.test", idempotencyKey: "customer:u_1:5" };
    expect(await client.createCustomer(args)).toBe("cus_9");
    expect(paths(sent)).toEqual(["POST customers"]);
    expect(sent[0].body).toBe("email=a@b.test&metadata[user_id]=u_1");
    expect(sent[0].headers["idempotency-key"]).toBe("customer:u_1:5");
  });

  it("logs a Plus checkout whose price at Stripe is not the one Foxing shows", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const line = { priceId: "price_m", amountCents: 799 };
    stripe({ body: { id: "cs_1", url: "u", amount_subtotal: 799 } });
    await client.createCheckoutSession({ ...session, line });
    expect(log).not.toHaveBeenCalled();
    stripe({ body: { id: "cs_1", url: "u", amount_subtotal: 899 } });
    await client.createCheckoutSession({ ...session, line });
    expect(String(log.mock.calls)).toContain("billing_price_mismatch");
    log.mockRestore();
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

    const listed = stripe({
      body: {
        data: [
          { id: "in_1", amount_remaining: 799 },
          { id: "in_2", amount_remaining: 1000 },
        ],
      },
    });
    const owes = (id: string, amountCents = 799, subscriptionId = "sub_1") => ({
      id,
      subscriptionId,
      amountCents,
    });
    const both = [owes("in_1"), owes("in_2", 1000)];
    expect(await client.listDue(["sub_1"])).toEqual(both);
    expect(paths(listed)).toEqual(["GET invoices?subscription=sub_1&status=open&limit=100"]);

    const sent = stripe(
      { body: { invoice_settings: { default_payment_method: "pm_new" } } },
      { body: {} },
      { body: {} },
      { body: {} },
      { body: {} },
      { status: 402, body: { error: { code: "card_declined" } } }, // the second stays open
      { body: { status: "open" } },
    );
    expect(await client.payWhatIsDue("cus_1", both)).toEqual({ paid: 1, owed: 1 });
    expect(paths(sent)).toEqual([
      "GET customers/cus_1",
      "POST subscriptions/sub_1",
      "POST invoices/in_1",
      "POST invoices/in_1/pay",
      "POST invoices/in_2",
      "POST invoices/in_2/pay",
      "GET invoices/in_2",
    ]);
    expect(sent[1].body).toBe("default_payment_method=pm_new");
    expect(sent[2].body).toBe("metadata[recovered]=1");
    // Each invoice's payment has its own key, by the card and the minute.
    expect(sent[3].headers["idempotency-key"]).toMatch(/^pay:in_1:pm_new:\d+$/);
    expect(sent[5].headers["idempotency-key"]).toMatch(/^pay:in_2:pm_new:\d+$/);
    // Refused because Stripe's own retry has just paid it: paid, not owed.
    stripe(
      { body: { invoice_settings: { default_payment_method: "pm_new" } } },
      { body: {} },
      { body: {} },
      { status: 400, body: { error: { type: "invalid_request_error" } } },
      { body: { status: "paid" } },
    );
    expect(await client.payWhatIsDue("cus_1", [owes("in_1")])).toEqual({ paid: 1, owed: 0 });
    // No card was saved: nothing is tried, and it is all still owed.
    const none = stripe(
      { body: { invoice_settings: { default_payment_method: null } } },
      { body: { status: "open" } },
    );
    expect(await client.payWhatIsDue("cus_1", [owes("in_1")])).toEqual({ paid: 0, owed: 1 });
    expect(paths(none)).toEqual(["GET customers/cus_1", "GET invoices/in_1"]);
    // A subscription that has just ended does not keep the next from being paid.
    const two = stripe(
      { body: { invoice_settings: { default_payment_method: "pm_new" } } },
      { status: 404, body: { error: { code: "resource_missing" } } },
      { body: { status: "void" } },
      { body: {} },
      { body: {} },
    );
    const split = [owes("in_8", 799, "sub_gone"), owes("in_9", 799, "sub_2")];
    expect(await client.payWhatIsDue("cus_1", split)).toEqual({ paid: 2, owed: 0 });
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

describe("billing with no Stripe keys", () => {
  it("answers that payments are not available, not a server error", async () => {
    await expect(
      notConfiguredBilling().createPortalSession({ customerId: "c", returnUrl: "r" }),
    ).rejects.toMatchObject({ status: 503 });
  });
});
