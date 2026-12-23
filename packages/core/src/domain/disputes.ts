// What a bank says about a payment: a dispute opened or decided, and a warning of fraud before one. Called with Stripe's events
// (order-events.ts), and held to its rules: each returns the writes for one batch, and can be replayed.
import { logEvent } from "@dustinedwards/site-runtime/log";
import { type BillingIntent, DISPUTE_FEE_CENTS, beforeTax } from "../billing";
import { boughtRepo, disputesRepo, leftLeadersRepo, ordersRepo } from "../repositories";
import { saleDisputedNotice } from "../repositories/money-notices";
import type { Stmt } from "../repositories/orders";
import type { Money } from "./orders";
import { moneyBackStmts, refundAtStripe, refundStmts } from "./settle";

/**
 * A bank's word about a payment Foxing has no row for. Stripe's events come in no order, so the word can come before the payment
 * itself: when the payment names one of Foxing's orders this throws, and Stripe sends the event again later. Otherwise (Plus from
 * before its payments were written down) a person must look.
 */
async function unknownPayment(m: Money, what: string, paymentIntentId: string): Promise<Stmt[]> {
  const { orderId } = await m.client.getPayment(paymentIntentId);
  if (orderId && (await ordersRepo.getOrder(m.db, orderId)))
    throw new Error(`The ${what} for order ${orderId} came before its payment.`);
  logEvent(`billing_${what}_unknown_payment`, { paymentIntentId }, { level: "error" });
  return [];
}

export async function disputeStmts(
  m: Money,
  intent: Extract<BillingIntent, { op: "dispute" }>,
  now: Date,
): Promise<Stmt[]> {
  const { db } = m;
  const found = await ordersRepo.getPaymentByIntent(db, intent.paymentIntentId);
  if (!found) return unknownPayment(m, "dispute", intent.paymentIntentId);
  const { order, payment } = found;
  const { disputeId } = intent;
  const asked = Math.min(
    intent.amountCents === null ? payment.amountCents : beforeTax(payment, intent.amountCents),
    payment.amountCents,
  );
  const left = payment.amountCents - payment.refundedCents;
  const subscribed = order.stripeSubscriptionId;
  const small = asked <= DISPUTE_FEE_CENTS;
  if (intent.lost === null) {
    // Too small to contest. While the bank is only asking, giving it back ends the matter with no dispute fee; when that is
    // all that was paid, what it paid for is over.
    if (small && intent.refundable) {
      const cents = Math.min(asked, left);
      if (subscribed)
        await m.client.endSubscription(subscribed, cents >= left ? "now" : "period_end");
      const refunded = await refundAtStripe(m, payment, cents, `dispute:${disputeId}`);
      return refundStmts(db, intent.paymentIntentId, refunded, now);
    }
    // Nothing more is charged to someone whose bank is taking a payment back: the subscription stops at the end of what is paid.
    if (subscribed) await m.client.endSubscription(subscribed, "period_end");
    // A small dispute is accepted. Stripe refusing that (a key without the right) must not lose the mark below.
    if (small)
      await m.client.closeDispute(disputeId).catch((err) => {
        logEvent(
          "billing_dispute_not_closed",
          { disputeId, error: String(err) },
          { level: "error" },
        );
      });
    const opened = disputesRepo.openedStmts(db, order, payment.id, disputeId, asked);
    const { clubId, transfer } = order;
    // Not for a dispute heard of already, and not to a new leader about the share of one who has left.
    if (
      clubId &&
      transfer === "leader" &&
      payment.disputeId !== disputeId &&
      !payment.leaderAccount
    )
      opened.push(
        saleDisputedNotice(db, {
          leaderId: payment.leaderId,
          clubId,
          disputeId,
          isAccepted: small,
        }),
      );
    return opened;
  }
  // Its end, heard already: Stripe may send it again under another event, even after a later dispute of the same payment. Written
  // as an event of its own, so that two deliveries at once cannot both be taken.
  const ended = `dispute_closed:${disputeId}`;
  if (await ordersRepo.eventSeen(db, ended)) return [];
  const decided = [
    ordersRepo.recordEvent(db, ended, "charge.dispute.closed"),
    disputesRepo.closedStmt(db, payment.id, disputeId),
  ];
  // The order says what it would have said had nobody disputed it: a subscription's as Stripe has it now.
  const sub = subscribed ? await m.client.getSubscription(subscribed) : null;
  const status = sub ? ordersRepo.statusOf(sub.status) : "paid";
  const back = ordersRepo.setOrderStmt(
    db,
    order.id,
    {
      status: status === "pending" ? "paid" : status,
      ...(sub ? { endsAtPeriodEnd: sub.cancelAtPeriodEnd } : {}),
    },
    ["disputed"],
  );
  if (!intent.lost) return [...decided, back];
  // The bank gave the money back to the buyer: what was asked counts as refunded, and the leader's share of it is owed back.
  const refunded = Math.min(payment.amountCents, payment.refundedCents + asked);
  const stmts = [
    ...decided,
    // The leader of the payment bears Stripe's fee for the dispute.
    leftLeadersRepo.disputeFeeStmt(db, payment.id, DISPUTE_FEE_CENTS),
    ...moneyBackStmts(db, order, payment, refunded, now),
  ];
  if (refunded < payment.amountCents) return [...stmts, back];
  // All of it: a subscription ends now, and Plus with it by its event. A seat is over here and now.
  if (subscribed) await m.client.endSubscription(subscribed, "now");
  if (subscribed && order.kind === "seat")
    stmts.push(
      ordersRepo.setOrderStmt(db, order.id, { status: "refunded" }, ["disputed"]),
      ...boughtRepo.endStmts(db, order),
    );
  return stmts;
}

export async function fraudWarningStmts(
  m: Money,
  intent: Extract<BillingIntent, { op: "fraud_warning" }>,
  now: Date,
): Promise<Stmt[]> {
  const { db } = m;
  const found = await ordersRepo.getPaymentByIntent(db, intent.paymentIntentId);
  if (!found) return unknownPayment(m, "fraud_warning", intent.paymentIntentId);
  const { order, payment } = found;
  if (payment.amountCents > DISPUTE_FEE_CENTS) {
    // A large one is a person's to decide.
    logEvent(
      "billing_fraud_warning",
      { orderId: order.id, paymentId: payment.id, paymentIntentId: intent.paymentIntentId },
      { level: "error" },
    );
    return [];
  }
  // The bank suspects the card was used without its owner: the money goes back before a dispute and its fee can come.
  if (order.stripeSubscriptionId) await m.client.endSubscription(order.stripeSubscriptionId, "now");
  const refunded = await refundAtStripe(m, payment, payment.amountCents - payment.refundedCents);
  return refundStmts(db, intent.paymentIntentId, refunded, now);
}
