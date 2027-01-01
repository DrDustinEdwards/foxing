// Pure interpretation of a verified Stripe event into an intent the orders domain carries out. No SDK, no DB.
import type { BillingEventLite } from "./client";

/**
 * Plus lasts while its payment is being retried: a failed charge alone is not a reason to take it away. `unpaid` is Stripe having
 * stopped its own retries with the subscription still there to be paid, so it counts the same; Foxing ends an overdue one itself
 * (order-events.ts, sweepPayments). It ends when the subscription is canceled.
 */
export function tierForStatus(status: string): "free" | "plus" {
  return ["active", "trialing", "past_due", "unpaid"].includes(status) ? "plus" : "free";
}

const ENDED = new Set(["canceled", "incomplete_expired"]);

/** The newest still-live subscription, else the newest: a late event for an old subscription must not decide the tier of someone who has since resubscribed. */
export function pickCurrentSubscription<T extends { status: string }>(newestFirst: T[]): T | null {
  return newestFirst.find((s) => !ENDED.has(s.status)) ?? newestFirst[0] ?? null;
}

export type BillingIntent =
  | {
      op: "checkout";
      /** False for a checkout that expired and never took money. Cards are all it takes, so a completed one is paid. */
      paid: boolean;
      orderId: string | null;
      sessionId: string;
      userId: string | null;
      customerId: string | null;
      subscriptionId: string | null;
      paymentIntentId: string | null;
      taxCents: number;
    }
  // Stripe does not promise event order, so a subscription event only says which subscription to read again.
  | { op: "subscription"; subscriptionId: string; customerId: string; orderId: string | null }
  | {
      op: "invoice";
      paid: boolean;
      invoiceId: string;
      orderId: string | null;
      subscriptionId: string;
      customerId: string | null;
      /** Tax included. */
      amountCents: number;
      taxCents: number;
      /** Stripe had to try the card again before it paid (https://docs.stripe.com/api/invoices/object: attempt_count). */
      retried: boolean;
      /** When Stripe says it was paid, in seconds (status_transitions.paid_at); null when it does not say. */
      paidAt: number | null;
      /** The time the invoice's money buys, in seconds; null when its lines do not say. */
      period: { start: number; end: number } | null;
    }
  | { op: "refund"; paymentIntentId: string; refundedCents: number }
  | {
      op: "dispute";
      paymentIntentId: string;
      disputeId: string;
      /** Null while it is open. */
      lost: boolean | null;
      /** What the bank is asking back. */
      amountCents: number | null;
      /** The bank is only asking (an inquiry) and the charge can still be refunded, which ends the matter with no dispute fee. */
      refundable: boolean;
    }
  // The card's bank suspects fraud and no dispute has come yet (https://docs.stripe.com/api/radar/early_fraud_warnings/object).
  | { op: "fraud_warning"; paymentIntentId: string }
  | { op: "account"; accountId: string }
  | { op: "ignore" };

function str(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function obj(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === "object" ? (v as Record<string, unknown>) : {};
}

const num = (v: unknown): number => (typeof v === "number" ? v : 0);

/**
 * The time an invoice's charged lines cover. It is each line's own period: an invoice's `period_start` and `period_end` are not the
 * time it sells (https://docs.stripe.com/api/invoices/object, https://docs.stripe.com/api/invoice-line-item/object).
 */
function periodOf(lines: unknown): { start: number; end: number } | null {
  const data = obj(lines).data;
  const periods = (Array.isArray(data) ? data : [])
    .filter((line) => num(obj(line).amount) > 0)
    .map((line) => obj(obj(line).period));
  const starts = periods.map((p) => num(p.start));
  const ends = periods.map((p) => num(p.end));
  if (periods.length === 0 || starts.includes(0) || ends.includes(0)) return null;
  return { start: Math.min(...starts), end: Math.max(...ends) };
}

export function interpretStripeEvent(event: BillingEventLite): BillingIntent {
  const o = event.object;
  const orderId = str(obj(o.metadata).order_id);
  // A leader's account has one thing to tell Foxing: that it changed. Nothing else it sends can pay an order.
  if (event.account && event.type !== "account.updated") return { op: "ignore" };
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.expired": {
      const sessionId = str(o.id);
      if (!sessionId) return { op: "ignore" };
      return {
        op: "checkout",
        paid: event.type === "checkout.session.completed",
        orderId,
        sessionId,
        userId: str(o.client_reference_id),
        customerId: str(o.customer),
        subscriptionId: str(o.subscription),
        paymentIntentId: str(o.payment_intent),
        taxCents: num(obj(o.total_details).amount_tax),
      };
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const subscriptionId = str(o.id);
      const customerId = str(o.customer);
      if (!subscriptionId || !customerId) return { op: "ignore" };
      return { op: "subscription", subscriptionId, customerId, orderId };
    }
    case "invoice.paid":
    case "invoice.payment_failed": {
      const invoiceId = str(o.id);
      // https://docs.stripe.com/changelog/basil/2025-03-31/adds-new-parent-field-to-invoicing-objects
      const parent = obj(o.parent);
      const details =
        parent.type === "subscription_details" ? obj(parent.subscription_details) : {};
      const subscriptionId = str(details.subscription);
      // Foxing sends no invoices of its own: only a subscription's are for something it sold.
      if (!invoiceId || !subscriptionId) return { op: "ignore" };
      return {
        op: "invoice",
        paid: event.type === "invoice.paid",
        invoiceId,
        orderId: str(obj(details.metadata).order_id),
        subscriptionId,
        customerId: str(o.customer),
        amountCents: num(o.amount_paid),
        // https://docs.stripe.com/api/invoices/object#invoice_object-total_taxes
        taxCents: (Array.isArray(o.total_taxes) ? o.total_taxes : []).reduce(
          (sum: number, tax) => sum + num(obj(tax).amount),
          0,
        ),
        retried:
          (typeof o.attempt_count === "number" && o.attempt_count > 1) ||
          obj(o.metadata).recovered === "1",
        paidAt: num(obj(o.status_transitions).paid_at) || null,
        period: periodOf(o.lines),
      };
    }
    case "charge.refunded": {
      const paymentIntentId = str(o.payment_intent);
      if (!paymentIntentId || typeof o.amount_refunded !== "number") return { op: "ignore" };
      return { op: "refund", paymentIntentId, refundedCents: o.amount_refunded };
    }
    case "charge.dispute.created":
    case "charge.dispute.closed": {
      const paymentIntentId = str(o.payment_intent);
      const disputeId = str(o.id);
      if (!paymentIntentId || !disputeId) return { op: "ignore" };
      const closed = event.type === "charge.dispute.closed";
      return {
        op: "dispute",
        paymentIntentId,
        disputeId,
        lost: closed ? o.status === "lost" : null,
        amountCents: typeof o.amount === "number" ? o.amount : null,
        refundable: String(o.status).startsWith("warning") && o.is_charge_refundable === true,
      };
    }
    case "radar.early_fraud_warning.created": {
      const paymentIntentId = str(o.payment_intent);
      return paymentIntentId && o.actionable === true
        ? { op: "fraud_warning", paymentIntentId }
        : { op: "ignore" };
    }
    case "account.updated":
      return event.account ? { op: "account", accountId: event.account } : { op: "ignore" };
    default:
      return { op: "ignore" };
  }
}
