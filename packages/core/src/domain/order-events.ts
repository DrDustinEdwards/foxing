// What a payment provider's event does to Foxing's copy. Stripe is the record (plan 4a, stack check part 4): an event is read, any
// Stripe lookups it needs are made, and then its event id and every change it causes are written in ONE batch, each change conditional
// on the state it expects. Whatever must then be done at Stripe (a leader's transfer, taking a refund's share back) is settlePayments,
// which the five-minute job repeats until it has happened, and compareWithStripe reads Stripe again every night.
import { logEvent } from "@dustinedwards/site-runtime/log";
import {
  type BillingEventLite,
  type BillingIntent,
  type BillingSubscriptionLite,
  PLUS_PRICING,
  interpretStripeEvent,
  splitPayment,
} from "../billing";
import type { Db } from "../db";
import { ordersRepo, paymentsRepo, profilesRepo } from "../repositories";
import type { LeaderAccountRow, Order, Stmt } from "../repositories/orders";
import { notifications } from "../schema";

import type { Money } from "./orders";

const seconds = (unix: number | null) => (unix ? new Date(unix * 1000) : null);

/** A subscription's Stripe status as an order's. */
function orderStatus(status: string): "paid" | "past_due" | typeof ordersRepo.CANCELED | "pending" {
  if (status === "active" || status === "trialing") return "paid";
  if (status === "past_due") return "past_due";
  if (status === "incomplete") return "pending";
  return ordersRepo.CANCELED;
}

/** Plus: the customer's current Plus subscription decides, whichever subscription the event was about. */
async function plusStmts(m: Money, userId: string, customerId: string): Promise<Stmt[]> {
  const sub = await m.client.getCurrentSubscription(customerId);
  if (!sub) {
    // The customer has never had a subscription at a Plus price, so this one is nothing Foxing sells.
    logEvent("billing_unknown_subscription", { customerId }, { level: "error" });
    return [];
  }
  const status = orderStatus(sub.status);
  const periodEnd = seconds(sub.currentPeriodEnd);
  const values = { status, periodEnd, endsAtPeriodEnd: sub.cancelAtPeriodEnd };
  const order =
    (await ordersRepo.getOrderBySubscription(m.db, sub.id)) ??
    (sub.orderId ? await ordersRepo.getOrder(m.db, sub.orderId) : null);
  return [
    order
      ? ordersRepo.setOrderStmt(m.db, order.id, { ...values, stripeSubscriptionId: sub.id }, [
          "pending",
          "paid",
          "past_due",
          ordersRepo.CANCELED,
        ])
      : // A subscription from before orders existed gets its order now, so the tier can count it.
        ordersRepo.insertOrderStmt(m.db, {
          ...values,
          userId,
          kind: "plus",
          priceKind: sub.plusPlan ?? "monthly",
          amountCents:
            sub.plusPlan === "annual" ? PLUS_PRICING.annualCents : PLUS_PRICING.monthlyCents,
          currency: "usd",
          transfer: "none",
          stripeSubscriptionId: sub.id,
        }),
    ordersRepo.endOtherPlusStmt(m.db, userId, sub.id),
    ordersRepo.plusTierStmt(m.db, userId, sub.status, periodEnd),
  ];
}

/** A seat's monthly subscription as Stripe has it now. */
function seatSubscriptionStmts(db: Db, order: Order, sub: BillingSubscriptionLite): Stmt[] {
  const status = orderStatus(sub.status);
  if (status === "pending") return [];
  const stmts: Stmt[] = [
    ordersRepo.setOrderStmt(
      db,
      order.id,
      { status, periodEnd: seconds(sub.currentPeriodEnd), endsAtPeriodEnd: sub.cancelAtPeriodEnd },
      // A refunded or disputed order keeps saying so after its subscription ends.
      status === ordersRepo.CANCELED
        ? ["paid", "past_due"]
        : ["paid", "past_due", ordersRepo.CANCELED],
    ),
  ];
  if (!order.clubId || !order.userId) return stmts;
  if (status === "paid")
    stmts.push(ordersRepo.setSeatStmt(db, order.clubId, order.userId, "active", ["past_due"]));
  else if (status === "past_due")
    stmts.push(
      ordersRepo.setSeatStmt(db, order.clubId, order.userId, "past_due", ["active"]),
      db
        .insert(notifications)
        .values({
          userId: order.userId,
          type: "payment_problem",
          title: "This month's payment didn't go through",
          body: "Update your card to keep your seat.",
          data: { readId: order.clubId, orderId: order.id },
          dedupeKey: `payment_problem:${order.id}:${sub.currentPeriodEnd}`,
        })
        .onConflictDoNothing(),
    );
  else
    stmts.push(
      ordersRepo.setSeatStmt(db, order.clubId, order.userId, "ended", ["active", "past_due"]),
    );
  return stmts;
}

async function subscriptionStmts(
  m: Money,
  subscriptionId: string,
  customerId: string,
  orderId: string | null,
): Promise<Stmt[]> {
  const order =
    (await ordersRepo.getOrderBySubscription(m.db, subscriptionId)) ??
    (orderId ? await ordersRepo.getOrder(m.db, orderId) : null);
  if (order?.kind === "seat")
    return seatSubscriptionStmts(m.db, order, await m.client.getSubscription(subscriptionId));
  const profile = order?.userId
    ? await profilesRepo.getProfileById(m.db, order.userId)
    : await profilesRepo.getProfileByStripeCustomerId(m.db, customerId);
  // Not linked yet (the subscription's event came before its checkout's); the checkout's event will do this.
  return profile ? plusStmts(m, profile.id, customerId) : [];
}

async function intentStmts(m: Money, intent: BillingIntent, now: Date): Promise<Stmt[]> {
  const { db } = m;
  switch (intent.op) {
    case "checkout": {
      const order = intent.orderId ? await ordersRepo.getOrder(db, intent.orderId) : null;
      if (!order) {
        // A Plus checkout that names its reader but no order (one opened before orders existed): the reader is linked to the
        // customer and the subscription gets its order, as for any subscriber from before.
        if (!intent.paid || !intent.userId || !intent.customerId || !intent.subscriptionId)
          return [];
        return [
          profilesRepo.linkStripeCustomerStmt(db, intent.userId, intent.customerId),
          ...(await plusStmts(m, intent.userId, intent.customerId)),
        ];
      }
      if (intent.paid === null)
        return [ordersRepo.setOrderStmt(db, order.id, { status: "expired" }, ["pending"])];
      const stmts: Stmt[] = [];
      // One Stripe customer per reader; a reader who already has one keeps it.
      if (order.userId && intent.customerId)
        stmts.push(profilesRepo.linkStripeCustomerStmt(db, order.userId, intent.customerId));
      if (!intent.paid) return stmts;
      const ids = {
        stripeCheckoutId: intent.sessionId,
        stripeSubscriptionId: intent.subscriptionId,
        stripePaymentIntentId: intent.paymentIntentId,
      };
      if (order.kind === "plus") {
        if (!order.userId || !intent.customerId || !intent.subscriptionId) return stmts;
        const sub = await m.client.getSubscription(intent.subscriptionId);
        const periodEnd = seconds(sub.currentPeriodEnd);
        return [
          ...stmts,
          ordersRepo.setOrderStmt(
            db,
            order.id,
            { ...ids, status: orderStatus(sub.status), periodEnd },
            ["pending"],
          ),
          ordersRepo.plusTierStmt(db, order.userId, sub.status, periodEnd),
        ];
      }
      // A seat bought once is paid by this one payment; a monthly seat's payments come as invoices.
      if (intent.paymentIntentId)
        stmts.push(
          ordersRepo.insertPaymentStmt(db, {
            orderId: order.id,
            stripePaymentIntentId: intent.paymentIntentId,
            amountCents: order.amountCents,
            paidAt: now,
          }),
        );
      return [...stmts, ...ordersRepo.paidStmts(db, order, ids, now)];
    }
    case "subscription":
      return subscriptionStmts(m, intent.subscriptionId, intent.customerId, intent.orderId);
    case "invoice": {
      const order =
        (intent.orderId ? await ordersRepo.getOrder(db, intent.orderId) : null) ??
        (intent.subscriptionId
          ? await ordersRepo.getOrderBySubscription(db, intent.subscriptionId)
          : await ordersRepo.getOrderByInvoice(db, intent.invoiceId));
      // Plus follows its subscription's events; an invoice with no order is not a seat.
      if (!order || order.kind !== "seat") return [];
      if (!intent.paid) {
        if (!intent.subscriptionId) return [];
        return seatSubscriptionStmts(
          db,
          order,
          await m.client.getSubscription(intent.subscriptionId),
        );
      }
      const paymentIntentId = await m.client.getInvoicePayment(intent.invoiceId);
      // Nothing was charged: a free first invoice, or one paid outside Stripe.
      if (!paymentIntentId || intent.amountCents === 0) return [];
      const stmts: Stmt[] = [
        ordersRepo.insertPaymentStmt(db, {
          orderId: order.id,
          stripeInvoiceId: intent.invoiceId,
          stripePaymentIntentId: paymentIntentId,
          amountCents: intent.amountCents,
          paidAt: now,
        }),
        ...ordersRepo.paidStmts(db, order, { stripeSubscriptionId: intent.subscriptionId }, now),
      ];
      if (intent.subscriptionId)
        stmts.push(
          ...seatSubscriptionStmts(
            db,
            order,
            await m.client.getSubscription(intent.subscriptionId),
          ),
        );
      return stmts;
    }
    case "refund":
      return refundStmts(db, intent.paymentIntentId, intent.refundedCents, now);
    case "dispute": {
      const found = await ordersRepo.getPaymentByIntent(db, intent.paymentIntentId);
      if (!found) return [];
      const { order, payment } = found;
      if (intent.lost === null)
        return [
          ordersRepo.setOrderStmt(db, order.id, { status: "disputed" }, ["paid", "past_due"]),
        ];
      if (!intent.lost)
        return [ordersRepo.setOrderStmt(db, order.id, { status: "paid" }, ["disputed"])];
      // The bank gave the money back to the buyer: the seat ends and the leader's share is owed back, as for a refund.
      if (order.stripeSubscriptionId)
        await m.client.endSubscription(order.stripeSubscriptionId, "now");
      const stmts = paymentsRepo.refundedStmts(db, payment, payment.amountCents, now);
      if (order.clubId && order.userId)
        stmts.push(
          ordersRepo.setSeatStmt(db, order.clubId, order.userId, "ended", ["active", "past_due"]),
        );
      return stmts;
    }
    case "account": {
      const row = await paymentsRepo.getLeaderAccountByStripeId(db, intent.accountId);
      return row ? leaderAccountStmts(m, row) : [];
    }
    case "ignore":
      return [];
  }
}

/**
 * Reads the leader's account from Stripe into its row. `restricted` is an account that worked and now does not. A list, because a
 * promise of one statement would run it when awaited.
 */
export async function leaderAccountStmts(m: Money, row: LeaderAccountRow): Promise<Stmt[]> {
  const state = await m.client.getLeaderAccount(row.stripeAccountId);
  const enabled = state.transfersActive && state.payoutsEnabled;
  return [
    paymentsRepo.setLeaderAccountStmt(m.db, row.stripeAccountId, {
      status: enabled ? "enabled" : row.status === "incomplete" ? "incomplete" : "restricted",
      payoutsEnabled: enabled,
      country: state.country,
      currency: state.currency,
    }),
  ];
}

async function refundStmts(
  db: Db,
  paymentIntentId: string,
  refundedCents: number,
  now: Date,
): Promise<Stmt[]> {
  const found = await ordersRepo.getPaymentByIntent(db, paymentIntentId);
  if (!found || found.payment.refundedCents >= refundedCents) return [];
  const { order, payment } = found;
  const stmts = paymentsRepo.refundedStmts(db, payment, refundedCents, now);
  // A seat bought once that is refunded in full ends (a class's seats are the leader's to close). A monthly seat ends with its subscription.
  if (refundedCents >= payment.amountCents && order.priceKind !== "monthly") {
    stmts.push(ordersRepo.setOrderStmt(db, order.id, { status: "refunded" }, ["paid", "disputed"]));
    if (order.clubId && order.userId && order.priceKind === "once")
      stmts.push(
        ordersRepo.setSeatStmt(db, order.clubId, order.userId, "ended", ["active", "past_due"]),
      );
  }
  return stmts;
}

/** Writes a refund down: called with Stripe's event, and by the refund request itself so its answer is already true. */
export async function applyRefund(
  db: Db,
  paymentIntentId: string,
  refundedCents: number,
  now: Date,
): Promise<void> {
  await ordersRepo.runBatch(db, await refundStmts(db, paymentIntentId, refundedCents, now));
}

/**
 * One verified Stripe event. "duplicate" when its id is already recorded. A failure writes nothing, the event id included, so Stripe's
 * retry is handled from the start.
 */
export async function handleStripeEvent(
  m: Money,
  event: BillingEventLite,
  now = new Date(),
): Promise<"done" | "duplicate"> {
  if (await ordersRepo.eventSeen(m.db, event.id)) return "duplicate";
  const stmts = await intentStmts(m, interpretStripeEvent(event), now);
  try {
    await ordersRepo.runBatch(m.db, [ordersRepo.recordEvent(m.db, event.id, event.type), ...stmts]);
  } catch (err) {
    // The same event, delivered twice at once: the other delivery's batch holds the id.
    if (await ordersRepo.eventSeen(m.db, event.id)) return "duplicate";
    throw err;
  }
  // The event is safely recorded; what is still owed at Stripe is retried by the five-minute job if this fails.
  try {
    await refundUnseated(m, now);
    await settlePayments(m, now);
  } catch (err) {
    logEvent(
      "billing_settle_failed",
      { eventId: event.id, error: String(err) },
      { level: "error" },
    );
  }
  return "done";
}

/**
 * Someone removed from a read while they were at Stripe has paid for a seat they did not get: the payment goes straight back and a
 * monthly seat's subscription stops.
 */
async function refundUnseated(m: Money, now: Date): Promise<void> {
  for (const { payment, order } of await paymentsRepo.listUnseatedPayments(m.db)) {
    if (!payment.stripePaymentIntentId) continue;
    if (order.stripeSubscriptionId)
      await m.client.endSubscription(order.stripeSubscriptionId, "now");
    await m.client.createRefund({
      paymentIntentId: payment.stripePaymentIntentId,
      amountCents: payment.amountCents,
      idempotencyKey: `refund:${payment.id}:${payment.amountCents}`,
    });
    await applyRefund(m.db, payment.stripePaymentIntentId, payment.amountCents, now);
  }
}

const SETTLE_BATCH = 25;

/**
 * Finishes each payment at Stripe: reads the card fee Stripe took, splits what is left between the leader and Foxing, and sends the
 * leader's share as a transfer tied to the charge. Then takes back the leader's share of anything refunded; what Stripe will not take
 * back is kept as the leader's debt and comes out of their next transfers. Safe to run again at any point.
 */
export async function settlePayments(m: Money, now = new Date()): Promise<void> {
  const { db, client } = m;
  for (const { payment, order, leaderId } of await paymentsRepo.listUnsettledPayments(
    db,
    SETTLE_BATCH,
  )) {
    if (!payment.stripePaymentIntentId) continue;
    const paid = await client.getPayment(payment.stripePaymentIntentId);
    // Stripe has not written the charge to the balance yet; the next run reads it.
    if (paid.cardFeeCents === null) continue;
    // A payment already given back in full has no share to send.
    const shared = order.transfer === "leader" && payment.refundedCents < payment.amountCents;
    const account = shared && leaderId ? await paymentsRepo.getLeaderAccount(db, leaderId) : null;
    if (shared && account?.status !== "enabled") {
      logEvent("billing_transfer_waiting", { orderId: order.id, leaderId }, { level: "error" });
      continue;
    }
    const split = splitPayment(payment.amountCents, paid.cardFeeCents, account !== null);
    const taken = account ? Math.min(account.owedCents, split.leaderCents) : 0;
    const send = split.leaderCents - taken;
    const transfer =
      account && send > 0
        ? await client.createTransfer({
            accountId: account.stripeAccountId,
            amountCents: send,
            currency: order.currency,
            chargeId: paid.chargeId,
            orderId: order.id,
            idempotencyKey: `transfer:${payment.id}:${send}`,
          })
        : null;
    await ordersRepo.runBatch(
      db,
      paymentsRepo.settlePaymentStmts(
        db,
        payment,
        {
          cardFeeCents: paid.cardFeeCents,
          feeCents: split.feeCents,
          stripeTransferId: transfer?.id ?? null,
        },
        account ? { userId: account.userId, takenCents: taken } : null,
        now,
      ),
    );
  }

  for (const payment of await paymentsRepo.listPaymentsToReverse(db, SETTLE_BATCH)) {
    if (!payment.stripeTransferId) continue;
    const share = payment.amountCents - payment.cardFeeCents - payment.feeCents;
    const due = Math.ceil((share * payment.refundedCents) / payment.amountCents);
    const reversed = await client.reverseTransfer({
      transferId: payment.stripeTransferId,
      amountCents: due - payment.reversedCents,
      idempotencyKey: `reversal:${payment.id}:${due}`,
    });
    await ordersRepo.runBatch(db, paymentsRepo.reversedStmts(db, payment, due, !reversed));
  }
}

/** The five-minute job: seats nobody paid for are freed, dead checkouts closed, and payments settled. */
export async function sweepPayments(m: Money, now = new Date()) {
  const seatsFreed = await ordersRepo.releaseUnpaidSeats(m.db, now);
  const ordersExpired = await ordersRepo.expireStaleOrders(m.db, now);
  await refundUnseated(m, now);
  await settlePayments(m, now);
  return { seatsFreed, ordersExpired };
}

const COMPARE_LIMIT = 300;
const COMPARE_DAYS = 120;

/**
 * The nightly compare: Stripe is read again for every live subscription and every recent payment, and Foxing's copy is corrected by
 * the same statements an event would have run. A correction means an event was missed, so each one is logged as an error.
 */
export async function compareWithStripe(m: Money, now = new Date()) {
  const { db, client } = m;
  let corrected = 0;
  const subscriptions = await paymentsRepo.listLiveSubscriptions(db, COMPARE_LIMIT);
  for (const order of subscriptions) {
    if (!order.stripeSubscriptionId) continue;
    const sub = await client.getSubscription(order.stripeSubscriptionId);
    if (orderStatus(sub.status) === order.status) continue;
    corrected += 1;
    logEvent(
      "billing_compare_corrected",
      { orderId: order.id, stripe: sub.status },
      { level: "error" },
    );
    await ordersRepo.runBatch(db, await subscriptionStmts(m, sub.id, sub.customerId, order.id));
  }
  const since = new Date(now.getTime() - COMPARE_DAYS * 24 * 60 * 60_000);
  const payments = await paymentsRepo.listPaymentsSince(db, since, COMPARE_LIMIT);
  for (const payment of payments) {
    if (!payment.stripePaymentIntentId) continue;
    const paid = await client.getPayment(payment.stripePaymentIntentId);
    if (paid.refundedCents <= payment.refundedCents) continue;
    corrected += 1;
    logEvent(
      "billing_compare_corrected",
      { orderId: payment.orderId, refundedCents: paid.refundedCents },
      { level: "error" },
    );
    await applyRefund(db, payment.stripePaymentIntentId, paid.refundedCents, now);
  }
  if (subscriptions.length === COMPARE_LIMIT || payments.length === COMPARE_LIMIT)
    logEvent("billing_compare_capped", { limit: COMPARE_LIMIT }, { level: "error" });
  await settlePayments(m, now);
  return { subscriptions: subscriptions.length, payments: payments.length, corrected };
}
