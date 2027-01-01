// What a payment provider's event does to Foxing's copy. Stripe is the record: an event is read, any Stripe lookups it needs are
// made, and then its event id and every change it causes are written in ONE batch, each change conditional on the state it expects.
// Moving money at Stripe (a leader's transfer, taking a refund's share back) is the five-minute job's alone (sweepPayments),
// which repeats it until it has happened, and compareWithStripe reads Stripe again every night. The one thing an event does
// at Stripe itself is end a subscription nobody owns any longer.
import { runBatch } from "@dustinedwards/site-runtime/d1";
import { logEvent } from "@dustinedwards/site-runtime/log";
import {
  type BillingEventLite,
  type BillingIntent,
  type BillingSubscriptionLite,
  PLUS_PRICING,
  beforeTax,
  interpretStripeEvent,
  tierForStatus,
} from "../billing";
import { DAY_MS } from "../time";
import { boughtRepo, ordersRepo, paymentsRepo, plusRepo, profilesRepo } from "../repositories";
import {
  listLiveSubscriptions,
  listPaymentsSince,
  listPlusWithoutOrder,
} from "../repositories/nightly-compare";
import type { LeaderAccountRow, Order, Stmt } from "../repositories/orders";
import { moneyBackNotice, noticeStmt, payoutsPausedNotice } from "../repositories/money-notices";

import { disputeStmts, fraudWarningStmts } from "./disputes";
import { endLeftBilling, type Money } from "./orders";
import { applyRefund, each, refundAtStripe, refundStmts, sweepPayments as sweep } from "./settle";

/**
 * The five-minute job. After the money is moved, a subscription whose card is still failing is ended before it would be charged for
 * a second month or year, and one that has never been paid (its first charge failed) is ended at once. Stripe is
 * read again first and decides: a card that has paid since is left alone, and so is one Stripe says was paid before, whose
 * payments were never written down here. Ending cancels what is still owed, so nothing can be paid for it.
 */
export async function sweepPayments(m: Money, clock = () => new Date()) {
  const swept = await sweep(m, clock);
  const now = clock();
  await each(
    "overdue",
    await ordersRepo.listOverdue(m.db, now),
    ({ order }) => order.id,
    async ({ order, paid }) => {
      const id = order.stripeSubscriptionId ?? "";
      const sub = await m.client.getSubscription(id);
      if (ordersRepo.statusOf(sub.status) === "past_due") {
        const over = ordersRepo.graceOver(seconds(sub.currentPeriodEnd), order.priceKind, now);
        if (!over && (paid || (await m.client.hasPaid(id)))) {
          // Looked at, it goes to the back of the line: 200 still inside their grace cannot hold up the rest.
          await ordersRepo.setOrder(m.db, order.id, {}, "past_due");
          return;
        }
        await m.client.endSubscription(id, "now");
      }
      await runBatch(m.db, await subscriptionStmts(m, id, sub.customerId, order.id));
    },
  );
  // Last: a backlog Stripe keeps refusing must not use up the run before the overdue are ended.
  await endLeftBilling(m);
  return swept;
}

const seconds = (unix: number | null) => (unix ? new Date(unix * 1000) : null);

/** How much of the time an invoice was for had passed when its subscription ended. */
function servedOf(period: { start: number; end: number } | null, endedAt: number | null) {
  if (!period || !endedAt) return "unknown";
  if (period.start >= endedAt) return "none";
  return period.end <= endedAt ? "all" : "part";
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
  const status = ordersRepo.statusOf(sub.status);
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
    // One that has never paid is ended at once, so there is nothing to keep.
    ...(status === "past_due" && order && (await ordersRepo.listPayments(m.db, [order.id])).length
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
  return noticeStmt(db, {
    userId,
    type: "payment_problem",
    title: "Your payment didn't go through",
    body,
    data,
    dedupeKey: `payment_problem:${key}:${sub.currentPeriodEnd}`,
  });
}

/**
 * A seat's monthly or yearly subscription as Stripe has it now. One whose card failed keeps its seat while the card is retried; the
 * five-minute job ends it when its time is up (sweepPayments).
 */
async function seatSubscriptionStmts(m: Money, order: Order, subscriptionId: string) {
  const { db } = m;
  const sub = await m.client.getSubscription(subscriptionId);
  const status = ordersRepo.statusOf(sub.status);
  if (status === "pending") return [];
  const stmts: Stmt[] = [
    // A refunded order keeps saying so after its subscription ends. A disputed one is over with its subscription: what the bank
    // still asks back is on the payment.
    ordersRepo.setOrderStmt(
      db,
      order.id,
      { status, periodEnd: seconds(sub.currentPeriodEnd), endsAtPeriodEnd: sub.cancelAtPeriodEnd },
      status === ordersRepo.CANCELED ? ["paid", "past_due", "disputed"] : ["paid", "past_due"],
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
  if (profile) return plusStmts(m, profile.id, customerId);
  // Not linked yet (the subscription's event came before its checkout's): the checkout's event will do this. Or its reader is
  // gone: the order still follows its subscription, so it is not left owing for good.
  if (!order) return [];
  const status = ordersRepo.statusOf((await m.client.getSubscription(subscriptionId)).status);
  return status === "pending"
    ? []
    : [ordersRepo.setOrderStmt(m.db, order.id, { status }, ["paid", "past_due"])];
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
      if (!intent.paid)
        return [ordersRepo.setOrderStmt(db, order.id, { status: "expired" }, ["pending"])];
      const stmts: Stmt[] = [];
      // One Stripe customer per reader; a reader who already has one keeps it.
      if (order.userId && intent.customerId)
        stmts.push(profilesRepo.linkStripeCustomerStmt(db, order.userId, intent.customerId));
      const ids = {
        stripeCheckoutId: intent.sessionId,
        stripeSubscriptionId: intent.subscriptionId,
        stripePaymentIntentId: intent.paymentIntentId,
      };
      if (order.kind === "plus") {
        // The reader deleted their account with the checkout still open and then paid: nobody is left to have Plus.
        if (!order.userId && intent.subscriptionId) {
          await m.client.endSubscription(intent.subscriptionId, "now");
          // Its first invoice, when that was heard of before this and written down as paid, goes back: one heard of after
          // finds the subscription ended, and goes back there.
          for (const payment of await ordersRepo.listPayments(db, [order.id])) {
            const back = await refundAtStripe(
              m,
              payment,
              payment.amountCents - payment.refundedCents,
            );
            if (payment.stripePaymentIntentId)
              await applyRefund(db, payment.stripePaymentIntentId, back, now);
          }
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
            { ...ids, status: ordersRepo.statusOf(sub.status), periodEnd },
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
            taxCents: intent.taxCents,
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
        (await ordersRepo.getOrderBySubscription(db, intent.subscriptionId));
      // An invoice with no order is nothing Foxing sold.
      if (!order || (order.kind !== "seat" && order.kind !== "plus")) return [];
      // Plus is its customer's current subscription, read again; its payments are written down as a seat's are.
      const plus =
        order.kind === "plus" && intent.customerId
          ? () => subscriptionStmts(m, intent.subscriptionId, intent.customerId ?? "", order.id)
          : null;
      if (order.kind === "plus" && !plus) return [];
      if (!intent.paid)
        return plus ? plus() : seatSubscriptionStmts(m, order, intent.subscriptionId);
      const paymentIntentId = await m.client.getInvoicePayment(intent.invoiceId);
      // Nothing was charged at Stripe.
      if (!paymentIntentId || intent.amountCents === 0) return [];
      // An invoice of a subscription Stripe says has ended is settled by the time it was for: one wholly past the end, or for an
      // order that never opened, bought nothing and goes straight back. One for time that was used, all or part of it or with no
      // telling, is written down, and what of it is owed back, if any, is a person's to decide.
      const sub = await m.client.getSubscription(intent.subscriptionId);
      const ended = ordersRepo.statusOf(sub.status) === ordersRepo.CANCELED;
      const opened = order.status !== "pending" && order.status !== "expired";
      const served = servedOf(intent.period, sub.endedAt);
      const kept = ended && opened && served !== "none";
      if (kept)
        logEvent("billing_late_event_kept", { orderId: order.id, served }, { level: "error" });
      else if (ended) {
        logEvent("billing_late_invoice_refunded", { orderId: order.id }, { level: "warn" });
        const late = {
          id: paymentIntentId,
          stripePaymentIntentId: paymentIntentId,
          amountCents: intent.amountCents,
          taxCents: 0,
          refundedCents: 0,
        };
        const back = await refundAtStripe(m, late, late.amountCents, `late:${paymentIntentId}`);
        if (back < late.amountCents) throw new Error(`Stripe would not refund ${paymentIntentId}.`);
        const { userId } = order;
        // No payment is written for it, so the refund's own event finds nothing to say this.
        return userId
          ? [
              moneyBackNotice(
                db,
                { ...order, userId, paymentId: paymentIntentId },
                intent.amountCents,
                intent.amountCents,
              ),
            ]
          : [];
      }
      const payment = ordersRepo.insertPaymentStmt(db, order, {
        stripeInvoiceId: intent.invoiceId,
        stripePaymentIntentId: paymentIntentId,
        amountCents: intent.amountCents - intent.taxCents,
        taxCents: intent.taxCents,
        // Stripe's own time for it: an event that comes late is not a payment made late.
        paidAt: intent.paidAt ? new Date(intent.paidAt * 1000) : now,
        // Paid after its card had failed: by Stripe's retry, by the reader's new card, or by whoever chases failed payments. The
        // order says so unless the subscription's own event came first; Stripe's count of tries says so for a retry.
        recovered: order.status === "past_due" || intent.retried,
      });
      if (kept) return [payment];
      if (plus) return [payment, ...(await plus())];
      return [
        payment,
        ...(await boughtRepo.paidStmts(
          db,
          order,
          { stripeSubscriptionId: intent.subscriptionId },
          now,
        )),
        ...(await seatSubscriptionStmts(m, order, intent.subscriptionId)),
      ];
    }
    case "refund":
      return refundStmts(db, intent.paymentIntentId, intent.refundedCents, now);
    case "dispute":
      return disputeStmts(m, intent, now);
    case "fraud_warning":
      return fraudWarningStmts(m, intent, now);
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
  const stmts: Stmt[] = [
    paymentsRepo.setLeaderAccountStmt(m.db, row.stripeAccountId, {
      status: enabled ? "enabled" : row.status === "incomplete" ? "incomplete" : "restricted",
      payoutsEnabled: enabled,
      country: state.country,
      currency: state.currency,
    }),
  ];
  if (!enabled && row.status === "enabled" && row.userId) {
    const day = new Date().toISOString().slice(0, 10);
    stmts.push(payoutsPausedNotice(m.db, row.userId, row.stripeAccountId, day));
  }
  return stmts;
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
    await runBatch(m.db, [ordersRepo.recordEvent(m.db, event.id, event.type), ...stmts]);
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

/**
 * The nightly compare: Stripe is read again for the live subscriptions and the recent payments, and Foxing's copy is corrected by
 * the same statements an event would have run. A night reads up to COMPARE_LIMIT of each, and the next takes up the ones after,
 * so all are read in turn. A correction means an event was missed, so each one is logged as an error. It also
 * gives an order to a Plus subscription from before orders existed, and ends a phone store's Plus whose end was never reported.
 */
export async function compareWithStripe(m: Money, now = new Date()) {
  const { db, client } = m;
  const night = Math.floor(now.getTime() / DAY_MS);
  let corrected = 0;
  const fixed = (what: Record<string, unknown>) => {
    corrected += 1;
    logEvent("billing_compare_corrected", what, { level: "error" });
  };
  const subscriptions = await listLiveSubscriptions(db, COMPARE_LIMIT, night);
  await each(
    "compare_subscription",
    subscriptions,
    (o) => o.id,
    async (order) => {
      if (!order.stripeSubscriptionId) return;
      const sub = await client.getSubscription(order.stripeSubscriptionId);
      // All three an event would have brought: whether it runs, to when, and whether it stops there.
      const same =
        ordersRepo.statusOf(sub.status) === order.status &&
        sub.cancelAtPeriodEnd === order.endsAtPeriodEnd &&
        seconds(sub.currentPeriodEnd)?.getTime() === order.periodEnd?.getTime();
      if (same) return;
      // Counted once it is written: a correction that failed is tried again, not reported as made.
      await runBatch(db, await subscriptionStmts(m, sub.id, sub.customerId, order.id));
      fixed({ orderId: order.id, stripe: sub.status });
    },
  );
  const legacy = await listPlusWithoutOrder(db, COMPARE_LIMIT);
  await each(
    "compare_plus",
    legacy,
    (r) => r.id,
    async (reader) => {
      if (!reader.customerId) return;
      const sub = await client.getCurrentSubscription(reader.customerId);
      if (sub && tierForStatus(sub.status) === "plus")
        await runBatch(db, await plusStmts(m, reader.id, reader.customerId, sub));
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
      await runBatch(db, [
        ordersRepo.setOrderStmt(db, order.id, { status: ordersRepo.CANCELED }, [
          "paid",
          "past_due",
        ]),
        ...(order.userId ? [plusRepo.plusTierStatusStmt(db, order.userId)] : []),
      ]);
    },
  );
  const since = new Date(now.getTime() - COMPARE_DAYS * DAY_MS);
  const payments = await listPaymentsSince(db, since, COMPARE_LIMIT, night);
  await each(
    "compare_payment",
    payments,
    (p) => p.id,
    async (payment) => {
      if (!payment.stripePaymentIntentId) return;
      const paid = await client.getPayment(payment.stripePaymentIntentId);
      if (beforeTax(payment, paid.refundedCents) <= payment.refundedCents) return;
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
    async (row) => runBatch(db, await leaderAccountStmts(m, row)),
  );
  return { subscriptions: subscriptions.length, payments: payments.length, corrected };
}
