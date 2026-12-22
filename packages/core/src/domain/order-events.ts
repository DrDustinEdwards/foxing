// What a payment provider's event does to Foxing's copy. Stripe is the record (plan 4a, stack check part 4): an event is read, any
// Stripe lookups it needs are made, and then its event id and every change it causes are written in ONE batch, each change conditional
// on the state it expects. Whatever must then be done at Stripe (a leader's transfer, taking a refund's share back) is the five-minute
// job's alone (sweepPayments), which repeats it until it has happened, and compareWithStripe reads Stripe again every night.
import { logEvent } from "@dustinedwards/site-runtime/log";
import {
  type BillingEventLite,
  type BillingIntent,
  type BillingSubscriptionLite,
  PLUS_PRICING,
  interpretStripeEvent,
  tierForStatus,
} from "../billing";
import { boughtRepo, ordersRepo, paymentsRepo, plusRepo, profilesRepo } from "../repositories";
import type { LeaderAccountRow, Order, Stmt } from "../repositories/orders";
import { notifications } from "../schema";

import type { Money } from "./orders";
import { applyRefund, each, refundStmts } from "./settle";

export { sweepPayments } from "./settle";

const seconds = (unix: number | null) => (unix ? new Date(unix * 1000) : null);

/** A subscription's Stripe status as an order's. */
function orderStatus(status: string): "paid" | "past_due" | typeof ordersRepo.CANCELED | "pending" {
  if (status === "active" || status === "trialing") return "paid";
  if (status === "past_due") return "past_due";
  if (status === "incomplete") return "pending";
  return ordersRepo.CANCELED;
}

/** Plus: the customer's current Plus subscription decides, whichever subscription the event was about. */
async function plusStmts(
  m: Money,
  userId: string,
  customerId: string,
  current?: BillingSubscriptionLite,
): Promise<Stmt[]> {
  const sub = current ?? (await m.client.getCurrentSubscription(customerId));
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
          // A checkout Foxing had closed that Stripe took payment for all the same: Stripe is the record.
          "expired",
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
    plusRepo.endOtherPlusStmt(m.db, userId, sub.id),
    plusRepo.plusTierStmt(m.db, userId, sub.status, periodEnd),
  ];
}

/**
 * A seat's monthly subscription as Stripe has it now. One Stripe has given up collecting (`unpaid`) is ended there, so it bills
 * nothing more and the seat it held is over for good: the reader buys the seat again to come back.
 */
async function seatSubscriptionStmts(m: Money, order: Order, subscriptionId: string) {
  const { db } = m;
  const sub = await m.client.getSubscription(subscriptionId);
  if (sub.status === "unpaid") await m.client.endSubscription(sub.id, "now");
  const status = orderStatus(sub.status);
  if (status === "pending") return [];
  const stmts: Stmt[] = [
    // A refunded or disputed order keeps saying so after its subscription ends.
    ordersRepo.setOrderStmt(
      db,
      order.id,
      { status, periodEnd: seconds(sub.currentPeriodEnd), endsAtPeriodEnd: sub.cancelAtPeriodEnd },
      ["paid", "past_due"],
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
          title: "Your payment didn't go through",
          body: "Update your card to keep your seat.",
          data: { readId: order.clubId, orderId: order.id },
          dedupeKey: `payment_problem:${order.id}:${sub.currentPeriodEnd}`,
        })
        .onConflictDoNothing(),
    );
  else stmts.push(...boughtRepo.endStmts(db, order));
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
  if (order?.kind === "seat") return seatSubscriptionStmts(m, order, subscriptionId);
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
        // The reader deleted their account with the checkout still open and then paid: nobody is left to have Plus.
        if (!order.userId && intent.subscriptionId) {
          await m.client.endSubscription(intent.subscriptionId, "now");
          logEvent("billing_ownerless_plus", { orderId: order.id }, { level: "error" });
        }
        if (!order.userId || !intent.customerId || !intent.subscriptionId) return stmts;
        const sub = await m.client.getSubscription(intent.subscriptionId);
        const periodEnd = seconds(sub.currentPeriodEnd);
        return [
          ...stmts,
          ordersRepo.setOrderStmt(
            db,
            order.id,
            { ...ids, status: orderStatus(sub.status), periodEnd },
            ["pending", "expired"],
          ),
          plusRepo.plusTierStmt(db, order.userId, sub.status, periodEnd),
        ];
      }
      // A seat bought once is paid by this one payment; a monthly seat's payments come as invoices.
      if (intent.paymentIntentId)
        stmts.push(
          ordersRepo.insertPaymentStmt(db, order, {
            stripePaymentIntentId: intent.paymentIntentId,
            amountCents: order.amountCents,
            paidAt: now,
          }),
        );
      return [...stmts, ...(await boughtRepo.paidStmts(db, order, ids, now))];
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
        return seatSubscriptionStmts(m, order, intent.subscriptionId);
      }
      const paymentIntentId = await m.client.getInvoicePayment(intent.invoiceId);
      // Nothing was charged at Stripe. A class's invoice marked paid there (the school sent a check) still buys its seats; the
      // money never reached Stripe, so there is no share to send.
      if (!paymentIntentId || intent.amountCents === 0)
        return order.invoiceRef ? boughtRepo.paidStmts(db, order, {}, now) : [];
      // A month's invoice paid after its subscription, and the seat, had ended buys nothing: it goes straight back.
      if (intent.subscriptionId && order.status === ordersRepo.CANCELED) {
        logEvent("billing_late_invoice_refunded", { orderId: order.id }, { level: "warn" });
        await m.client.createRefund({
          paymentIntentId,
          amountCents: intent.amountCents,
          idempotencyKey: `refund:late:${paymentIntentId}`,
        });
        return [];
      }
      const stmts: Stmt[] = [
        ordersRepo.insertPaymentStmt(db, order, {
          stripeInvoiceId: intent.invoiceId,
          stripePaymentIntentId: paymentIntentId,
          amountCents: intent.amountCents,
          paidAt: now,
        }),
        ...(await boughtRepo.paidStmts(
          db,
          order,
          { stripeSubscriptionId: intent.subscriptionId },
          now,
        )),
      ];
      if (intent.subscriptionId)
        stmts.push(...(await seatSubscriptionStmts(m, order, intent.subscriptionId)));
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
      stmts.push(ordersRepo.setOrderStmt(db, order.id, { status: "refunded" }, ["disputed"]));
      // A class's seats are the leader's to close.
      if (order.priceKind !== "group") stmts.push(...boughtRepo.endStmts(db, order));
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
  return "done";
}

const COMPARE_LIMIT = 300;
const COMPARE_DAYS = 120;
/** A phone store's Plus that ended this long ago with no word of a renewal has ended: well past any store's grace period. */
const STORE_LAPSE_DAYS = 35;
const DAY_MS = 24 * 60 * 60_000;

/**
 * The nightly compare: Stripe is read again for every live subscription and every recent payment, and Foxing's copy is corrected by
 * the same statements an event would have run. A correction means an event was missed, so each one is logged as an error. It also
 * gives an order to a Plus subscription from before orders existed, and ends a phone store's Plus whose end was never reported.
 */
export async function compareWithStripe(m: Money, now = new Date()) {
  const { db, client } = m;
  let corrected = 0;
  const fixed = (what: Record<string, unknown>) => {
    corrected += 1;
    logEvent("billing_compare_corrected", what, { level: "error" });
  };
  const subscriptions = await paymentsRepo.listLiveSubscriptions(db, COMPARE_LIMIT);
  await each(
    "compare_subscription",
    subscriptions,
    (o) => o.id,
    async (order) => {
      if (!order.stripeSubscriptionId) return;
      const sub = await client.getSubscription(order.stripeSubscriptionId);
      if (orderStatus(sub.status) === order.status) return;
      fixed({ orderId: order.id, stripe: sub.status });
      await ordersRepo.runBatch(db, await subscriptionStmts(m, sub.id, sub.customerId, order.id));
    },
  );
  const legacy = await paymentsRepo.listPlusWithoutOrder(db, COMPARE_LIMIT);
  await each(
    "compare_plus",
    legacy,
    (r) => r.id,
    async (reader) => {
      if (!reader.customerId) return;
      const sub = await client.getCurrentSubscription(reader.customerId);
      if (sub && tierForStatus(sub.status) === "plus")
        await ordersRepo.runBatch(db, await plusStmts(m, reader.id, reader.customerId, sub));
    },
  );
  const lapsed = await plusRepo.listLapsedStoreOrders(
    db,
    new Date(now.getTime() - STORE_LAPSE_DAYS * DAY_MS),
  );
  await each(
    "compare_store",
    lapsed,
    (o) => o.id,
    async (order) => {
      fixed({ orderId: order.id, store: "lapsed" });
      await ordersRepo.runBatch(db, [
        ordersRepo.setOrderStmt(db, order.id, { status: ordersRepo.CANCELED }, [
          "paid",
          "past_due",
        ]),
        ...(order.userId ? [plusRepo.plusTierStatusStmt(db, order.userId)] : []),
      ]);
    },
  );
  const since = new Date(now.getTime() - COMPARE_DAYS * DAY_MS);
  const payments = await paymentsRepo.listPaymentsSince(db, since, COMPARE_LIMIT);
  await each(
    "compare_payment",
    payments,
    (p) => p.id,
    async (payment) => {
      if (!payment.stripePaymentIntentId) return;
      const paid = await client.getPayment(payment.stripePaymentIntentId);
      if (paid.refundedCents <= payment.refundedCents) return;
      fixed({ orderId: payment.orderId, refundedCents: paid.refundedCents });
      await applyRefund(db, payment.stripePaymentIntentId, paid.refundedCents, now);
    },
  );
  // A leader's account Stripe has stopped, whose event never came, would have every transfer to it refused.
  const leaders = await paymentsRepo.listEnabledLeaderAccounts(db);
  await each(
    "compare_leader",
    leaders,
    (l) => l.userId,
    async (row) => ordersRepo.runBatch(db, await leaderAccountStmts(m, row)),
  );
  if (subscriptions.length === COMPARE_LIMIT || payments.length === COMPARE_LIMIT)
    logEvent("billing_compare_capped", { limit: COMPARE_LIMIT }, { level: "error" });
  return { subscriptions: subscriptions.length, payments: payments.length, corrected };
}
