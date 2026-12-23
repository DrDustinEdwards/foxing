// What Foxing asks of Stripe about buyers; connect.ts is the leaders' side. Every call goes through stripe-call.ts, with fetch and
// SubtleCrypto (the SDK was 238 KB of the Worker for a handful of calls). Routes depend on the BillingClient interface; tests inject a stub.
import { hmacSha256Hex } from "@dustinedwards/site-runtime/encoding";
import { safeEqual } from "@dustinedwards/site-runtime/compare";
import { type BillingPlan, type BillingPriceConfig, TERMS_LINE } from "./config";
import { type ConnectClient, connectCalls } from "./connect";
import { DomainError, domainErrors } from "../domain/errors";
import { StripeError, id, stripeCaller } from "./stripe-call";
import { pickCurrentSubscription } from "./webhook";

/** What is being paid for: one of Plus's stored prices, or a seat priced by its read. */
export type CheckoutLine =
  | { priceId: string }
  | (Pick<BillingInvoiceArgs, "amountCents" | "currency" | "taxCode"> & {
      name: string;
      /** How often it is charged again; null for a thing paid for once. */
      interval: "month" | "year" | null;
    });

export type BillingCheckoutArgs = {
  /** The order this pays; Stripe carries it on the session, the payment and the subscription. */
  orderId: string;
  line: CheckoutLine;
  quantity: number;
  /** Free days before the first charge; Plus only, for a reader who has never subscribed. */
  trialDays: number | null;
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

export type BillingInvoiceArgs = {
  orderId: string;
  payerName: string;
  payerEmail: string;
  /** Where the payer is, for sales tax. */
  payerZip: string;
  taxCode: string;
  description: string;
  amountCents: number;
  currency: string;
  daysUntilDue: number;
  idempotencyKey: string;
};

/** `updateCard` opens the portal on its one "add a payment method" step, and comes back to `returnUrl` once the card is saved. */
export type BillingPortalArgs = { customerId: string; returnUrl: string; updateCard?: boolean };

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
  orderId: string | null;
  /** Which Plus price it bills, or null for a subscription that is not Plus (a monthly seat). */
  plusPlan: BillingPlan | null;
};

export type BillingPayment = {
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
  createCheckoutSession(args: BillingCheckoutArgs): Promise<{ id: string; url: string }>;
  /** Closes a session nobody should pay any more. One already paid or expired is left as it is. */
  expireCheckoutSession(sessionId: string): Promise<void>;
  createPortalSession(args: BillingPortalArgs): Promise<{ url: string }>;
  /** A Stripe-hosted invoice, emailed to a payer who is not a Foxing user. */
  createInvoice(args: BillingInvoiceArgs): Promise<{ id: string; url: string }>;
  /** Cancels an invoice nobody should pay any more. One already paid or void is left as it is. */
  voidInvoice(invoiceId: string): Promise<void>;
  verifyWebhook(payload: string, signature: string): Promise<BillingEventLite>;
  getSubscription(subscriptionId: string): Promise<BillingSubscriptionLite>;
  /** The customer's current Plus subscription: one whose price is a Plus price. A seat's subscription never counts. */
  getCurrentSubscription(customerId: string): Promise<BillingSubscriptionLite | null>;
  /** "now" first cancels the subscription's open invoices, so that nothing more can be paid for what has ended. */
  endSubscription(subscriptionId: string, when: "period_end" | "now"): Promise<void>;
  /** Makes a newly saved card each subscription's card and pays what each owes; an invoice it is refused for stays open, as `owed`. */
  payWhatIsDue(
    customerId: string,
    subscriptionIds: string[],
  ): Promise<{ paid: number; owed: number }>;
  /** Whether the subscription has ever been paid any money: a trial's free first invoice is not that. */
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
  /** Stripe adds sales tax to every checkout, renewal and invoice, on top of the price. */
  tax: boolean;
};

/** Stand-in used when Stripe secrets are absent: every method throws, and the API answers 503. */
export function notConfiguredBilling(): BillingClient {
  const fail = (): never => {
    throw new DomainError("unavailable", "Payments are not available right now.", 503);
  };
  return new Proxy({} as BillingClient, { get: () => fail });
}

type StripeSubscription = {
  id: string;
  status: string;
  customer: string | { id: string };
  cancel_at_period_end?: boolean;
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
    orderId: sub.metadata?.order_id ?? null,
    plusPlan: items.some((i) => i.price?.id === prices.annual)
      ? "annual"
      : items.some((i) => i.price?.id === prices.monthly)
        ? "monthly"
        : null,
  };
}

const WEBHOOK_TOLERANCE_SECONDS = 300;

export function createStripeBilling(config: StripeBillingConfig): BillingClient {
  const call = stripeCaller(config.secretKey);
  const automaticTax = config.tax ? { automatic_tax: { enabled: true } } : {};
  /**
   * A request Stripe may plainly refuse because the thing is already gone, paid or closed: false then, and the work goes on. A
   * request Foxing wrote wrongly says nothing about the thing, so it throws (https://docs.stripe.com/error-codes).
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
  /** A request that can only be refused because Stripe does not know the thing. */
  const unlessMissing = (request: Promise<unknown>) =>
    request.catch((err) => {
      if (!(err instanceof StripeError && err.stripeCode === "resource_missing")) throw err;
    });
  /** A subscription's invoices in one state (https://docs.stripe.com/api/invoices/list); none when Stripe no longer knows it. */
  const invoices = async (subscriptionId: string, status: "open" | "paid") => {
    let found: { id: string; amount_paid: number }[] = [];
    await unlessMissing(
      call<{ data: typeof found }>("GET", "invoices", {
        subscription: subscriptionId,
        status,
        limit: 100,
      }).then((list) => (found = list.data ?? [])),
    );
    return found;
  };
  return {
    async createCheckoutSession(a) {
      const recurring = "priceId" in a.line || a.line.interval !== null;
      const metadata = { order_id: a.orderId };
      const session = await call<{ id: string; url?: string }>(
        "POST",
        "checkout/sessions",
        {
          mode: recurring ? "subscription" : "payment",
          // Cards (and their wallets) say yes or no at once; a bank debit says days after the seat was let go. This API version
          // refuses `payment_method_types` (https://docs.stripe.com/changelog/endive/2026-09-30/remove-payment-method-types-checkout-sessions).
          allowed_payment_method_types: ["card"],
          line_items: [
            "priceId" in a.line
              ? { price: a.line.priceId, quantity: a.quantity }
              : {
                  price_data: {
                    currency: a.line.currency,
                    unit_amount: a.line.amountCents,
                    tax_behavior: "exclusive",
                    product_data: { name: a.line.name, tax_code: a.line.taxCode },
                    ...(a.line.interval ? { recurring: { interval: a.line.interval } } : {}),
                  },
                  quantity: a.quantity,
                },
          ],
          metadata,
          ...(recurring
            ? {
                subscription_data: {
                  metadata,
                  ...(a.trialDays ? { trial_period_days: a.trialDays } : {}),
                },
              }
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
      return { id: session.id, url: session.url };
    },

    async expireCheckoutSession(sessionId) {
      await unlessRefused(call("POST", `checkout/sessions/${id(sessionId)}/expire`));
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

    // https://docs.stripe.com/invoicing/integration: customer, draft invoice, its one line, then finalize, which gives the hosted page.
    async createInvoice(a) {
      const metadata = { order_id: a.orderId };
      const customer = await call<{ id: string }>(
        "POST",
        "customers",
        {
          name: a.payerName,
          email: a.payerEmail,
          address: { country: "US", postal_code: a.payerZip },
          metadata,
        },
        { idempotencyKey: `${a.idempotencyKey}:customer` },
      );
      const invoice = await call<{ id: string }>(
        "POST",
        "invoices",
        {
          customer: customer.id,
          collection_method: "send_invoice",
          days_until_due: a.daysUntilDue,
          description: a.description,
          metadata,
          ...automaticTax,
        },
        { idempotencyKey: `${a.idempotencyKey}:invoice` },
      );
      await call(
        "POST",
        "invoiceitems",
        {
          customer: customer.id,
          invoice: invoice.id,
          amount: a.amountCents,
          currency: a.currency,
          description: a.description,
          tax_behavior: "exclusive",
          tax_code: a.taxCode,
        },
        { idempotencyKey: `${a.idempotencyKey}:item` },
      );
      const open = await call<{ hosted_invoice_url?: string }>(
        "POST",
        `invoices/${id(invoice.id)}/finalize`,
        {},
        { idempotencyKey: `${a.idempotencyKey}:finalize` },
      );
      if (!open.hosted_invoice_url) throw new Error("Stripe did not return an invoice page.");
      await call(
        "POST",
        `invoices/${id(invoice.id)}/send`,
        {},
        {
          idempotencyKey: `${a.idempotencyKey}:send`,
        },
      );
      return { id: invoice.id, url: open.hosted_invoice_url };
    },

    // https://docs.stripe.com/api/invoices/void
    async voidInvoice(invoiceId) {
      await unlessRefused(call("POST", `invoices/${id(invoiceId)}/void`));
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
      if (when === "period_end") {
        await unlessRefused(
          call("POST", `subscriptions/${id(subscriptionId)}`, { cancel_at_period_end: true }),
        );
        return;
      }
      await unlessRefused(call("DELETE", `subscriptions/${id(subscriptionId)}`));
      // Canceling stops Stripe collecting an open invoice, but its link could still be paid
      // (https://docs.stripe.com/billing/subscriptions/cancel). Canceled first: a subscription must never be left alive with
      // nothing owed.
      for (const invoice of await invoices(subscriptionId, "open"))
        await this.voidInvoice(invoice.id);
    },

    // The portal saves a new card on the customer; a subscription Checkout made keeps its own card, so it is set there too
    // (https://docs.stripe.com/api/subscriptions/update), and each open invoice is paid with it (https://docs.stripe.com/api/invoices/pay).
    async payWhatIsDue(customerId, subscriptionIds) {
      const customer = await call<{
        invoice_settings?: { default_payment_method?: string | null };
      }>("GET", `customers/${id(customerId)}`);
      const card = customer.invoice_settings?.default_payment_method;
      let paid = 0;
      let owed = 0;
      for (const subscriptionId of subscriptionIds) {
        // One that has just ended, or is not theirs, does not keep the others from being paid.
        const theirs =
          !!card &&
          (await unlessRefused(
            call("POST", `subscriptions/${id(subscriptionId)}`, { default_payment_method: card }),
          ));
        for (const invoice of await invoices(subscriptionId, "open")) {
          const pay = async () => {
            await call("POST", `invoices/${id(invoice.id)}`, { metadata: { recovered: "1" } });
            return call("POST", `invoices/${id(invoice.id)}/pay`, { payment_method: card });
          };
          if (theirs && (await unlessRefused(pay()))) paid += 1;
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
      await unlessRefused(call("POST", `disputes/${id(disputeId)}/close`));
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
