// What Foxing asks of Stripe about buyers; connect.ts is the leaders' side. Every call goes through stripe-call.ts, with fetch and
// SubtleCrypto (the SDK was 238 KB of the Worker for a handful of calls). Routes depend on the BillingClient interface; tests inject a stub.
import { hmacSha256Hex } from "@dustinedwards/site-runtime/encoding";
import { safeEqual } from "@dustinedwards/site-runtime/compare";
import { type BillingPlan, type BillingPriceConfig, TERMS_LINE } from "./config";
import { type ConnectClient, connectCalls } from "./connect";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { domainErrors, paymentsUnavailable } from "../domain/errors";
import { StripeError, id, stripeCaller } from "./stripe-call";
import { pickCurrentSubscription } from "./webhook";

/** What is being paid for: one of Plus's stored prices, or a seat priced by its read. */
type CheckoutLine =
  | { priceId: string; amountCents: number }
  | {
      name: string;
      taxCode: string;
      amountCents: number;
      currency: string;
      /** How often it is charged again; null for a thing paid for once. */
      interval: "month" | "year" | null;
    };

type BillingCheckoutArgs = {
  /** The order this pays; Stripe carries it on the session, the payment and the subscription. */
  orderId: string;
  line: CheckoutLine;
  customerEmail: string;
  clientReferenceId: string;
  existingCustomerId: string | null;
  successUrl: string;
  cancelUrl: string;
  refunds: string; // when the money can come back, said beside the pay button
  /** Stripe returns the same session for a repeated request with this key, so a retried call opens no second one. */
  idempotencyKey: string;
  /** Unix seconds the session stops accepting payment (Stripe allows 30 minutes to 24 hours). */
  expiresAt: number;
};

/** `updateCard` opens the portal on its one "add a payment method" step, and comes back to `returnUrl` once the card is saved. */
type BillingPortalArgs = { customerId: string; returnUrl: string; updateCard?: boolean };

/** `account` is set on an event about a leader's connected account. */
export type BillingEventLite = {
  id: string;
  type: string;
  object: Record<string, unknown>;
  account: string | null;
};

export type BillingSubscriptionLite = {
  id: string;
  status: string;
  currentPeriodEnd: number | null;
  customerId: string;
  cancelAtPeriodEnd: boolean;
  /** When it ended, in seconds; null while it has not. */
  endedAt: number | null;
  orderId: string | null;
  /** Which Plus price it bills, or null for a subscription that is not Plus (a monthly seat). */
  plusPlan: BillingPlan | null;
};

/** An open invoice of a subscription, and what is left to pay of it, tax included. */
export type DueInvoice = { id: string; subscriptionId: string; amountCents: number };

type BillingPayment = {
  chargeId: string;
  amountCents: number;
  /** What Stripe kept; null until Stripe has written the charge to the balance. */
  cardFeeCents: number | null;
  refundedCents: number;
  /** The name Stripe gave the charge's transfers once one was made; null before. */
  transferGroup: string | null;
  /** The order a checkout paid once was for, as Foxing wrote it on the payment; null on a subscription's payments. */
  orderId: string | null;
};

export interface BillingClient extends ConnectClient {
  /** True only on the stand-in for a Stripe that is not set up, so a checkout can refuse before it holds anything. */
  notConfigured?: true;
  /** A new customer for a reader who has none; asked for again with this key, the same one. */
  createCustomer(args: { userId: string; email: string; idempotencyKey: string }): Promise<string>;
  createCheckoutSession(args: BillingCheckoutArgs): Promise<{ id: string; url: string }>;
  /** Closes a session nobody should pay any more. One already paid or expired is left as it is. */
  expireCheckoutSession(sessionId: string): Promise<void>;
  createPortalSession(args: BillingPortalArgs): Promise<{ url: string }>;
  verifyWebhook(payload: string, signature: string): Promise<BillingEventLite>;
  getSubscription(subscriptionId: string): Promise<BillingSubscriptionLite>;
  /** The customer's current Plus subscription: one whose price is a Plus price. A seat's subscription never counts. */
  getCurrentSubscription(customerId: string): Promise<BillingSubscriptionLite | null>;
  /** "now" first cancels the subscription's open invoices, so that nothing more can be paid for what has ended. */
  endSubscription(subscriptionId: string, when: "period_end" | "now"): Promise<void>;
  /** The subscriptions' open invoices. */
  listDue(subscriptionIds: string[]): Promise<DueInvoice[]>;
  /** Makes a newly saved card the card of each invoice's subscription and pays the invoice; one it is refused for stays open, as `owed`. */
  payWhatIsDue(customerId: string, due: DueInvoice[]): Promise<{ paid: number; owed: number }>;
  /** Whether the subscription has ever been paid any money: a free first invoice (a store's or an old trial's) is not that. */
  hasPaid(subscriptionId: string): Promise<boolean>;
  /** Accepts a dispute as lost, with no evidence sent. It cannot be undone. One already closed is left as it is. */
  closeDispute(disputeId: string): Promise<void>;
  /** Removes the customer and their cards from Stripe for good, ending every subscription they have. */
  deleteCustomer(customerId: string): Promise<void>;
  /** The payment intent that paid an invoice, null while it is unpaid. */
  getInvoicePayment(invoiceId: string): Promise<string | null>;
  getPayment(paymentIntentId: string): Promise<BillingPayment>;
  createRefund(args: {
    paymentIntentId: string;
    amountCents: number | null; // null: all that is left
    idempotencyKey: string;
  }): Promise<void>;
}

export type StripeBillingConfig = {
  secretKey: string;
  /** The account's own endpoint first, then the connected accounts' endpoint when there is one. */
  webhookSecrets: string[];
  prices: BillingPriceConfig;
  /** Stripe adds sales tax to every checkout and renewal, on top of the price. */
  tax: boolean;
};

/** Stand-in used when Stripe secrets are absent: every method throws, and the API answers 503. */
export function notConfiguredBilling(): BillingClient {
  const fail = async (): Promise<never> => {
    throw paymentsUnavailable();
  };
  return new Proxy({} as BillingClient, {
    get: (_, key) => (key === "notConfigured" ? true : fail),
  });
}

type StripeSubscription = {
  id: string;
  status: string;
  customer: string | { id: string };
  cancel_at_period_end?: boolean;
  ended_at?: number | null;
  metadata?: Record<string, string>;
  current_period_end?: number;
  items?: { data?: { current_period_end?: number; price?: { id: string } }[] };
};

function lite(sub: StripeSubscription, prices: BillingPriceConfig): BillingSubscriptionLite {
  const items = sub.items?.data ?? [];
  const end = sub.current_period_end ?? items[0]?.current_period_end;
  return {
    id: sub.id,
    status: sub.status,
    currentPeriodEnd: typeof end === "number" ? end : null,
    customerId: typeof sub.customer === "string" ? sub.customer : sub.customer.id,
    cancelAtPeriodEnd: sub.cancel_at_period_end === true,
    endedAt: sub.ended_at ?? null,
    orderId: sub.metadata?.order_id ?? null,
    plusPlan: items.some((i) => i.price?.id === prices.annual)
      ? "annual"
      : items.some((i) => i.price?.id === prices.monthly)
        ? "monthly"
        : null,
  };
}

const WEBHOOK_TOLERANCE_SECONDS = 300;

/** The statuses Stripe gives a subscription, a checkout, an invoice or a dispute that nothing more can come of. */
const OVER = new Set(
  "canceled incomplete_expired complete expired paid void won lost prevented warning_closed".split(
    " ",
  ),
);

export function createStripeBilling(config: StripeBillingConfig): BillingClient {
  const call = stripeCaller(config.secretKey);
  const automaticTax = config.tax ? { automatic_tax: { enabled: true } } : {};
  /**
   * A card or a payment Stripe may plainly refuse: false then, and the work goes on. A request Foxing wrote wrongly says nothing
   * about the card, so it throws (https://docs.stripe.com/error-codes).
   */
  const unlessRefused = async (request: Promise<unknown>): Promise<boolean> => {
    try {
      await request;
      return true;
    } catch (err) {
      if (!(err instanceof StripeError && err.refused) || err.stripeCode?.startsWith("parameter"))
        throw err;
      return false;
    }
  };
  /** Null when Stripe does not know the thing; any other refusal throws. */
  const unlessMissing = <T>(request: Promise<T>): Promise<T | null> =>
    request.catch((err) => {
      if (!(err instanceof StripeError && err.stripeCode === "resource_missing")) throw err;
      return null;
    });
  const isOver = async (path: string) => {
    const thing = await unlessMissing(call<{ status: string }>("GET", path));
    return !thing || OVER.has(thing.status);
  };
  /**
   * A request that ends the thing at `path`. Stripe's docs name no error code for one already ended
   * (https://docs.stripe.com/error-codes), so a refusal is settled by reading it: one that is over, or that Stripe does not know,
   * needs nothing more, and for one that is not the refusal throws.
   */
  const unlessOver = async (path: string, request: Promise<unknown>): Promise<void> => {
    try {
      await unlessMissing(request);
    } catch (err) {
      if (!(err instanceof StripeError && err.refused) || !(await isOver(path))) throw err;
    }
  };
  /** A subscription's invoices in one state (https://docs.stripe.com/api/invoices/list); none when Stripe no longer knows it. */
  const invoices = async (subscriptionId: string, status: "open" | "paid") => {
    const list = await unlessMissing(
      call<{ data?: { id: string; amount_paid: number; amount_remaining: number }[] }>(
        "GET",
        "invoices",
        {
          subscription: subscriptionId,
          status,
          limit: 100,
        },
      ),
    );
    return list?.data ?? [];
  };
  return {
    // https://docs.stripe.com/api/customers/create
    async createCustomer(a) {
      const customer = await call<{ id: string }>(
        "POST",
        "customers",
        { email: a.email, metadata: { user_id: a.userId } },
        { idempotencyKey: a.idempotencyKey },
      );
      return customer.id;
    },

    async createCheckoutSession(a) {
      const recurring = "priceId" in a.line || a.line.interval !== null;
      const metadata = { order_id: a.orderId };
      const session = await call<{ id: string; url?: string; amount_subtotal?: number }>(
        "POST",
        "checkout/sessions",
        {
          mode: recurring ? "subscription" : "payment",
          // Cards (and their wallets) say yes or no at once; a bank debit says days after the seat was let go. This API version
          // refuses `payment_method_types` (https://docs.stripe.com/changelog/endive/2026-09-30/remove-payment-method-types-checkout-sessions).
          allowed_payment_method_types: ["card"],
          line_items: [
            "priceId" in a.line
              ? { price: a.line.priceId, quantity: 1 }
              : {
                  price_data: {
                    currency: a.line.currency,
                    unit_amount: a.line.amountCents,
                    tax_behavior: "exclusive",
                    product_data: { name: a.line.name, tax_code: a.line.taxCode },
                    ...(a.line.interval ? { recurring: { interval: a.line.interval } } : {}),
                  },
                  quantity: 1,
                },
          ],
          metadata,
          ...(recurring
            ? { subscription_data: { metadata } }
            : // One customer per reader, so a seat bought once and Plus share the reader's billing page.
              {
                payment_intent_data: { metadata },
                customer_creation: a.existingCustomerId ? undefined : "always",
              }),
          client_reference_id: a.clientReferenceId,
          ...automaticTax,
          // The address typed at this checkout is the one taxed, and the one their renewals are taxed by.
          customer_update: config.tax && a.existingCustomerId ? { address: "auto" } : undefined,
          ...(a.existingCustomerId
            ? { customer: a.existingCustomerId }
            : { customer_email: a.customerEmail }),
          success_url: a.successUrl,
          cancel_url: a.cancelUrl,
          expires_at: a.expiresAt,
          custom_text: { submit: { message: `${TERMS_LINE} ${a.refunds}` } },
        },
        { idempotencyKey: a.idempotencyKey },
      );
      if (!session.url) throw new Error("Stripe did not return a checkout URL.");
      // Plus's price is kept at Stripe and shown by Foxing: the two must say the same. Stripe's page shows the buyer its own.
      if (
        "priceId" in a.line &&
        (session.amount_subtotal ?? a.line.amountCents) !== a.line.amountCents
      )
        logEvent(
          "billing_price_mismatch",
          { ...a.line, stripeCents: session.amount_subtotal },
          { level: "error" },
        );
      return { id: session.id, url: session.url };
    },

    async expireCheckoutSession(sessionId) {
      const path = `checkout/sessions/${id(sessionId)}`;
      await unlessOver(path, call("POST", `${path}/expire`));
    },

    async createPortalSession(a) {
      // https://docs.stripe.com/customer-management/portal-deep-links: the flow saves the card as the customer's default.
      const flow = {
        type: "payment_method_update",
        after_completion: { type: "redirect", redirect: { return_url: a.returnUrl } },
      };
      const session = await call<{ url: string }>("POST", "billing_portal/sessions", {
        customer: a.customerId,
        // Leaving without saving a card comes back to the plain page: only a saved card comes back to be charged.
        return_url: a.updateCard ? a.returnUrl.split("?")[0] : a.returnUrl,
        ...(a.updateCard ? { flow_data: flow } : {}),
      });
      return { url: session.url };
    },

    // Stripe-Signature: t=<seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">, one v1 per secret in rotation.
    async verifyWebhook(payload, signature) {
      const parts = signature.split(",").map((p) => p.split("=") as [string, string]);
      const t = parts.find(([k]) => k === "t")?.[1] ?? "";
      const signedBy = await Promise.all(
        config.webhookSecrets.map(async (secret) => {
          const expected = await hmacSha256Hex(secret, `${t}.${payload}`);
          const matches = parts.map(async ([k, v]) => k === "v1" && safeEqual(v, expected));
          return (await Promise.all(matches)).includes(true);
        }),
      );
      const invalid = () => domainErrors.forbidden("Invalid signature.");
      if (!signedBy.includes(true)) throw invalid();
      if (Math.abs(Date.now() / 1000 - Number(t)) > WEBHOOK_TOLERANCE_SECONDS) throw invalid();
      const event = JSON.parse(payload) as {
        id: string;
        type: string;
        account?: string;
        data: { object: Record<string, unknown> };
      };
      // An event about a leader's account must come signed by the connected accounts' endpoint, and Foxing's own by Foxing's:
      // neither endpoint's secret can vouch for the other's events.
      if (!signedBy[event.account ? 1 : 0]) throw invalid();
      return {
        id: event.id,
        type: event.type,
        object: event.data.object,
        account: event.account ?? null,
      };
    },

    async getSubscription(subscriptionId) {
      return lite(
        await call<StripeSubscription>("GET", `subscriptions/${id(subscriptionId)}`),
        config.prices,
      );
    },

    async getCurrentSubscription(customerId) {
      // Newest first. Resolving by customer, not by the event's subscription, keeps a late
      // event for an old subscription from downgrading someone who has since resubscribed.
      const { data } = await call<{ data: StripeSubscription[] }>("GET", "subscriptions", {
        customer: customerId,
        status: "all",
        limit: 100,
      });
      return pickCurrentSubscription(
        data.map((sub) => lite(sub, config.prices)).filter((sub) => sub.plusPlan),
      );
    },

    // Already ended at Stripe: there is nothing left to stop.
    async endSubscription(subscriptionId, when) {
      const path = `subscriptions/${id(subscriptionId)}`;
      if (when === "period_end")
        return unlessOver(path, call("POST", path, { cancel_at_period_end: true }));
      await unlessOver(path, call("DELETE", path));
      // Canceling stops Stripe collecting an open invoice, but its link could still be paid
      // (https://docs.stripe.com/billing/subscriptions/cancel), so it is voided (https://docs.stripe.com/api/invoices/void); one
      // already paid or void is left as it is. Canceled first: a subscription must never be left alive with nothing owed.
      for (const invoice of await invoices(subscriptionId, "open")) {
        const owed = `invoices/${id(invoice.id)}`;
        await unlessOver(owed, call("POST", `${owed}/void`));
      }
    },

    async listDue(subscriptionIds) {
      const due: DueInvoice[] = [];
      for (const subscriptionId of subscriptionIds)
        for (const invoice of await invoices(subscriptionId, "open"))
          due.push({ id: invoice.id, subscriptionId, amountCents: invoice.amount_remaining });
      return due;
    },

    // The portal saves a new card on the customer; a subscription Checkout made keeps its own card, so it is set there too
    // (https://docs.stripe.com/api/subscriptions/update), and each open invoice is paid with it (https://docs.stripe.com/api/invoices/pay).
    async payWhatIsDue(customerId, due) {
      const customer = await call<{
        invoice_settings?: { default_payment_method?: string | null };
      }>("GET", `customers/${id(customerId)}`);
      const card = customer.invoice_settings?.default_payment_method;
      let paid = 0;
      let owed = 0;
      for (const subscriptionId of new Set(due.map((invoice) => invoice.subscriptionId))) {
        // One that has just ended, or is not theirs, does not keep the others from being paid.
        const theirs =
          !!card &&
          (await unlessRefused(
            call("POST", `subscriptions/${id(subscriptionId)}`, { default_payment_method: card }),
          ));
        for (const invoice of due.filter((i) => i.subscriptionId === subscriptionId)) {
          const path = `invoices/${id(invoice.id)}`;
          const pay = async () => {
            await call("POST", path, { metadata: { recovered: "1" } });
            // A second press or tab gets the first one's answer. The key lasts a minute, because Stripe repeats a declined card's
            // answer for as long as its key is used (https://docs.stripe.com/api/idempotent_requests).
            const idempotencyKey = `pay:${invoice.id}:${card}:${Math.floor(Date.now() / 60_000)}`;
            return call("POST", `${path}/pay`, { payment_method: card }, { idempotencyKey });
          };
          // Not paid here, it may have been paid a moment before by Stripe's own retry, or voided with its subscription.
          if ((theirs && (await unlessRefused(pay()))) || (await isOver(path))) paid += 1;
          else owed += 1;
        }
      }
      return { paid, owed };
    },

    async hasPaid(subscriptionId) {
      return (await invoices(subscriptionId, "paid")).some((invoice) => invoice.amount_paid > 0);
    },

    // https://docs.stripe.com/api/disputes/close
    async closeDispute(disputeId) {
      const path = `disputes/${id(disputeId)}`;
      await unlessOver(path, call("POST", `${path}/close`));
    },

    // https://docs.stripe.com/api/customers/delete
    async deleteCustomer(customerId) {
      await unlessMissing(call("DELETE", `customers/${id(customerId)}`));
    },

    // An invoice no longer names its payment; its invoice payments do
    // (https://docs.stripe.com/changelog/basil/2025-03-31/add-support-for-multiple-partial-payments-on-invoices).
    async getInvoicePayment(invoiceId) {
      const { data } = await call<{
        data: { status: string; payment: { payment_intent?: string } }[];
      }>("GET", "invoice_payments", { invoice: invoiceId, limit: 10 });
      return data.find((p) => p.status === "paid")?.payment.payment_intent ?? null;
    },

    async getPayment(paymentIntentId) {
      const intent = await call<{
        metadata?: { order_id?: string };
        latest_charge: {
          id: string;
          amount: number;
          amount_refunded: number;
          transfer_group: string | null;
          balance_transaction: { fee: number } | null;
        } | null;
      }>("GET", `payment_intents/${id(paymentIntentId)}`, {
        expand: ["latest_charge.balance_transaction"],
      });
      const charge = intent.latest_charge;
      if (!charge) throw new Error(`Stripe payment ${paymentIntentId} has no charge.`);
      return {
        chargeId: charge.id,
        amountCents: charge.amount,
        cardFeeCents: charge.balance_transaction?.fee ?? null,
        refundedCents: charge.amount_refunded,
        transferGroup: charge.transfer_group,
        orderId: intent.metadata?.order_id ?? null,
      };
    },

    async createRefund(a) {
      await call(
        "POST",
        "refunds",
        { payment_intent: a.paymentIntentId, amount: a.amountCents ?? undefined },
        { idempotencyKey: a.idempotencyKey },
      );
    },

    ...connectCalls(call),
  };
}
