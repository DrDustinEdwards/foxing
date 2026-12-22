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
  SMALL_DISPUTE_CENTS,
  interpretStripeEvent,
  tierForStatus,
} from "../billing";
import { boughtRepo, ordersRepo, paymentsRepo, plusRepo, profilesRepo } from "../repositories";
import type { LeaderAccountRow, Order, Stmt } from "../repositories/orders";
import { notifications } from "../schema";

import type { Money } from "./orders";
import { applyRefund, each, moneyBackStmts, refundStmts, sweepPayments as sweep } from "./settle";

/**
 * The five-minute job. After the money is moved, a subscription whose card is still failing is ended before it would be charged for
 * a second month or year, and one that has never been paid (a Plus trial whose first charge failed) is ended at once. Stripe is
 * read again first: a card that has paid since is left alone. Ending cancels what is still owed, so nothing can be paid for it.
 */
export async function sweepPayments(m: Money, clock = () => new Date()) {
  const swept = await sweep(m, clock);
  const overdue = await ordersRepo.listOverdue(m.db, clock());
  await each(
    "overdue",
    overdue,
    (order) => order.id,
    async (order) => {
      const id = order.stripeSubscriptionId ?? "";
      const sub = await m.client.getSubscription(id);
      if (orderStatus(sub.status) === "past_due") await m.client.endSubscription(id, "now");
      await ordersRepo.runBatch(m.db, await subscriptionStmts(m, id, sub.customerId, order.id));
    },
  );
  return swept;
}

const seconds = (unix: number | null) => (unix ? new Date(unix * 1000) : null);

/** A subscription's Stripe status as an order's. One Stripe has stopped retrying (`unpaid`) can still be paid, so it is past due. */
function orderStatus(status: string): "paid" | "past_due" | typeof ordersRepo.CANCELED | "pending" {
  if (status === "active" || status === "trialing") return "paid";
  if (status === "past_due" || status === "unpaid") return "past_due";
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
    ...(status === "past_due"
      ? [problemStmt(m.db, userId, "Update your card to keep Foxing Plus.", `plus:${sub.id}`, sub)]
      : []),
  ];
}

/** The notice that a card failed, once for each period it failed in. Where it sends the reader is the web's and the phone's to say. */
function problemStmt(
  db: Money["db"],
  userId: string,
  body: string,
  key: string,
  sub: BillingSubscriptionLite,
  data: Record<string, string> = {},
): Stmt {
  return db
    .insert(notifications)
    .values({
      userId,
      type: "payment_problem",
      title: "Your payment didn't go through",
      body,
      data,
      dedupeKey: `payment_problem:${key}:${sub.currentPeriodEnd}`,
    })
    .onConflictDoNothing();
}

/**
 * A seat's monthly or yearly subscription as Stripe has it now. One whose card failed keeps its seat while the card is retried; the
 * five-minute job ends it when its time is up (settle.ts, endOverdue).
 */
async function seatSubscriptionStmts(m: Money, order: Order, subscriptionId: string) {
  const { db } = m;
  const sub = await m.client.getSubscription(subscriptionId);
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
      problemStmt(db, order.userId, "Update your card to keep your seat.", order.id, sub, {
        readId: order.clubId,
        orderId: order.id,
      }),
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
      // An invoice with no order is nothing Foxing sold.
      if (!order || (order.kind !== "seat" && order.kind !== "plus")) return [];
      // Plus is its customer's current subscription, read again; its payments are written down as a seat's are.
      const plus =
        order.kind === "plus" && intent.subscriptionId && intent.customerId
          ? () =>
              subscriptionStmts(m, intent.subscriptionId ?? "", intent.customerId ?? "", order.id)
          : null;
      if (order.kind === "plus" && !plus) return [];
      if (!intent.paid) {
        if (!intent.subscriptionId) return [];
        return plus ? plus() : seatSubscriptionStmts(m, order, intent.subscriptionId);
      }
      const paymentIntentId = await m.client.getInvoicePayment(intent.invoiceId);
      // Nothing was charged at Stripe. A class's invoice marked paid there (the school sent a check) still buys its seats; the
      // money never reached Stripe, so there is no share to send.
      if (!paymentIntentId || intent.amountCents === 0)
        return order.invoiceRef ? boughtRepo.paidStmts(db, order, {}, now) : [];
      // A month's invoice paid after its subscription had ended, and the seat or Plus with it, buys nothing: it goes straight back.
      if (intent.subscriptionId && order.status === ordersRepo.CANCELED) {
        logEvent("billing_late_invoice_refunded", { orderId: order.id }, { level: "warn" });
        await m.client.createRefund({
          paymentIntentId,
          amountCents: intent.amountCents,
          idempotencyKey: `refund:late:${paymentIntentId}`,
        });
        return [];
      }
      const payment = ordersRepo.insertPaymentStmt(db, order, {
        stripeInvoiceId: intent.invoiceId,
        stripePaymentIntentId: paymentIntentId,
        amountCents: intent.amountCents,
        paidAt: now,
        // Paid after its card had failed: by Stripe's retry, by the reader's new card, or by whoever chases failed payments. The
        // order says so unless the subscription's own event came first; Stripe's count of tries says so for a retry.
        recovered: order.status === "past_due" || intent.retried,
      });
      if (plus) return [payment, ...(await plus())];
      const stmts: Stmt[] = [
        payment,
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
      const asked = Math.min(intent.amountCents ?? payment.amountCents, payment.amountCents);
      const mark = (cents: number | null) => paymentsRepo.disputedStmt(db, payment.id, cents);
      const subscribed = order.stripeSubscriptionId;
      if (intent.lost === null) {
        // Nothing more is charged to someone whose bank is taking a payment back: the subscription stops at the end of what is paid.
        if (subscribed) await m.client.endSubscription(subscribed, "period_end");
        // Too small to contest. While the bank is only asking, a refund ends it with no dispute fee; after that it is accepted.
        if (asked <= SMALL_DISPUTE_CENTS) {
          if (intent.refundable) {
            await m.client.createRefund({
              paymentIntentId: intent.paymentIntentId,
              amountCents: payment.amountCents - payment.refundedCents,
              idempotencyKey: `refund:inquiry:${payment.id}`,
            });
            return [];
          }
          if (intent.disputeId) await m.client.closeDispute(intent.disputeId);
        }
        return [
          mark(asked),
          // Plus has no "disputed": its order follows its subscription.
          ...(order.kind === "plus"
            ? []
            : [
                ordersRepo.setOrderStmt(db, order.id, { status: "disputed" }, ["paid", "past_due"]),
              ]),
        ];
      }
      // Its renewals were stopped when the dispute opened, and stay stopped.
      const back = ordersRepo.setOrderStmt(
        db,
        order.id,
        { status: "paid", endsAtPeriodEnd: !!subscribed },
        ["disputed"],
      );
      if (!intent.lost) return [mark(null), back];
      // The bank gave the money back to the buyer: what was asked counts as refunded, and the leader's share of it is owed back.
      const refunded = Math.min(payment.amountCents, payment.refundedCents + asked);
      const stmts = [mark(null), ...moneyBackStmts(db, order, payment, refunded, now)];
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
    case "fraud_warning": {
      const found = await ordersRepo.getPaymentByIntent(db, intent.paymentIntentId);
      if (!found || found.payment.amountCents > SMALL_DISPUTE_CENTS) return [];
      const { order, payment } = found;
      // The bank suspects the card was used without its owner: the money goes back before a dispute and its fee can come.
      if (order.stripeSubscriptionId)
        await m.client.endSubscription(order.stripeSubscriptionId, "now");
      if (payment.refundedCents < payment.amountCents)
        await m.client.createRefund({
          paymentIntentId: intent.paymentIntentId,
          amountCents: payment.amountCents - payment.refundedCents,
          idempotencyKey: `refund:warning:${payment.id}`,
        });
      return [];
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
