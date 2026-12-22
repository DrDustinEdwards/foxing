// What is done at Stripe after a payment, all of it by the five-minute job: a payment that bought nothing is refunded, each payment's
// split is written and its leader's share sent, and the leader's share of a refund is taken back. Every step can be run again, or
// twice at once, and still happen once.
import { logEvent } from "@dustinedwards/site-runtime/log";
import { StripeError, splitPayment } from "../billing";
import type { Db } from "../db";
import { ordersRepo, paymentsRepo } from "../repositories";
import type { Order, OrderPayment, Stmt } from "../repositories/orders";
import type { Money } from "./orders";

export async function refundStmts(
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
  if (refundedCents < payment.amountCents) return stmts;
  // Money that bought nothing has gone back.
  stmts.push(ordersRepo.setOrderStmt(db, order.id, { status: "refunded" }, ["expired"]));
  if (order.priceKind !== "monthly") {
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

/** Runs `run` for each row. One row's failure is logged and never stops the rest, so one bad payment cannot hold up the others. */
async function each<T>(what: string, rows: T[], id: (row: T) => string, run: (row: T) => unknown) {
  for (const row of rows) {
    try {
      await run(row);
    } catch (err) {
      logEvent(`billing_${what}_failed`, { id: id(row), error: String(err) }, { level: "error" });
    }
  }
}

const SETTLE_BATCH = 50;

/**
 * A payment for an order that was closed, or whose buyer was removed, before the money arrived bought nothing: all of it goes back and
 * a monthly seat's subscription stops.
 */
async function refundUnseated(m: Money, now: Date): Promise<void> {
  const rows = await paymentsRepo.listUnseatedPayments(m.db, SETTLE_BATCH);
  await each(
    "unseated_refund",
    rows,
    (r) => r.payment.id,
    async ({ payment, order }) => {
      const intent = payment.stripePaymentIntentId;
      if (!intent) return;
      if (order.stripeSubscriptionId)
        await m.client.endSubscription(order.stripeSubscriptionId, "now");
      let refunded = payment.amountCents;
      try {
        await m.client.createRefund({
          paymentIntentId: intent,
          amountCents: payment.amountCents - payment.refundedCents,
          idempotencyKey: `refund:${payment.id}:${payment.amountCents}`,
        });
      } catch (err) {
        if (!(err instanceof StripeError && err.refused)) throw err;
        // Stripe will not refund that much: part has gone back already, or the bank took it. What Stripe holds is what is written.
        refunded = (await m.client.getPayment(intent)).refundedCents;
        if (refunded < payment.amountCents) throw err;
      }
      await applyRefund(m.db, intent, refunded, now);
    },
  );
}

/**
 * Finishes one payment at Stripe. First its split is written, once: the card fee Stripe took, Foxing's fee, and the leader's share
 * less what they owe. Then the share is sent as a transfer tied to the charge, under a key that is the payment's alone, so asking
 * again (a retry, two jobs at once) can only ever get the same transfer back.
 */
async function settle(m: Money, payment: OrderPayment, order: Order, now: Date): Promise<void> {
  const { db, client } = m;
  if (!payment.stripePaymentIntentId) return;
  const paid = await client.getPayment(payment.stripePaymentIntentId);
  let split = payment;
  if (split.transferCents === null) {
    // Stripe has not written the charge to the balance yet; the next run reads it.
    if (paid.cardFeeCents === null) return;
    // A payment already given back in full has no share to send.
    const shared = payment.leaderId !== null && payment.refundedCents < payment.amountCents;
    await ordersRepo.runBatch(
      db,
      paymentsRepo.splitStmts(
        db,
        payment,
        {
          cardFeeCents: paid.cardFeeCents,
          ...splitPayment(payment.amountCents, paid.cardFeeCents, shared),
        },
        now,
      ),
    );
    split = (await paymentsRepo.getPayment(db, payment.id)) ?? payment;
  }
  if (split.transferCents === null) return;
  let transferId: string | null = null;
  if (split.transferCents > 0) {
    const account = split.leaderId ? await paymentsRepo.getLeaderAccount(db, split.leaderId) : null;
    if (!account) {
      // The leader's account was deleted after the split: Foxing holds their share, for a person to send.
      logEvent(
        "billing_leader_gone",
        { paymentId: split.id, cents: split.transferCents },
        { level: "error" },
      );
    } else {
      if (account.status !== "enabled") return;
      const transfer = await client.createTransfer({
        accountId: account.stripeAccountId,
        amountCents: split.transferCents,
        currency: order.currency,
        chargeId: paid.chargeId,
        orderId: order.id,
        idempotencyKey: `transfer:${split.id}`,
      });
      transferId = transfer.id;
    }
  }
  await paymentsRepo.setSettled(db, split.id, transferId, now);
}

/**
 * Takes back the leader's share of what was refunded. Stripe is asked first how much of the transfer it has already taken back, so a
 * reversal that happened but was never written down is counted, not repeated. What cannot come back from Stripe (the share was kept
 * for an older debt, or the leader's Stripe balance is too small) becomes the leader's debt, and comes out of their next shares.
 */
async function reverse(m: Money, payment: OrderPayment): Promise<void> {
  const share = payment.amountCents - payment.cardFeeCents - payment.feeCents;
  const due = Math.ceil((share * payment.refundedCents) / payment.amountCents);
  const transferId = payment.stripeTransferId;
  const reversed = transferId
    ? Math.max(payment.reversedCents, await m.client.getTransferReversed(transferId))
    : payment.reversedCents;
  const outstanding = Math.max(0, due - reversed - payment.debtCents);
  const ask = Math.min(outstanding, (payment.transferCents ?? 0) - reversed);
  const took =
    transferId &&
    ask > 0 &&
    (await m.client.reverseTransfer({
      transferId,
      amountCents: ask,
      idempotencyKey: `reversal:${payment.id}:${reversed}:${ask}`,
    }))
      ? ask
      : 0;
  await paymentsRepo.setReversed(m.db, payment, {
    reversedCents: reversed + took,
    debtCents: payment.debtCents + outstanding - took,
  });
}

/**
 * The five-minute job, and the only place money is moved after a payment: seats nobody paid for are freed, dead checkouts closed,
 * payments that bought nothing refunded, each payment's split written and its leader's share sent, and refunded shares taken back.
 */
export async function sweepPayments(m: Money, now = new Date()) {
  const { db } = m;
  const seatsFreed = await ordersRepo.releaseUnpaidSeats(db, now);
  const ordersExpired = await ordersRepo.expireStaleOrders(db, now);
  await refundUnseated(m, now);
  const unsettled = await paymentsRepo.listUnsettledPayments(db, SETTLE_BATCH);
  await each(
    "settle",
    unsettled,
    (r) => r.payment.id,
    (r) => settle(m, r.payment, r.order, now),
  );
  const refunded = await paymentsRepo.listPaymentsToReverse(db, SETTLE_BATCH);
  await each(
    "reversal",
    refunded,
    (p) => p.id,
    (p) => reverse(m, p),
  );
  return { seatsFreed, ordersExpired };
}
