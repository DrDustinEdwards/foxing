// What is done at Stripe after a payment, all of it by the five-minute job: a payment that bought nothing is refunded, each payment's
// split is written and its leader's share sent, and the leader's share of a refund is taken back. Every step can be run again, or
// twice at once, and still happen once.
import { runBatch } from "@dustinedwards/site-runtime/d1";
import { logEvent } from "@dustinedwards/site-runtime/log";
import {
  StripeError,
  beforeTax,
  recurs,
  refundAsk,
  sharePercent,
  splitPayment,
  withTax,
} from "../billing";
import type { Db } from "../db";
import { boughtRepo, leftLeadersRepo, ordersRepo, paymentsRepo } from "../repositories";
import { moneyBackNotice } from "../repositories/money-notices";
import type { Order, OrderPayment, Stmt } from "../repositories/orders";
import type { Money } from "./orders";

/** Stripe says `stripeCents` of a payment, its tax included, has gone back in all. */
export async function refundStmts(
  db: Db,
  paymentIntentId: string,
  stripeCents: number,
  now: Date,
): Promise<Stmt[]> {
  const found = await ordersRepo.getPaymentByIntent(db, paymentIntentId);
  const refundedCents = found ? beforeTax(found.payment, stripeCents) : 0;
  if (!found || found.payment.refundedCents >= refundedCents) return [];
  return moneyBackStmts(db, found.order, found.payment, refundedCents, now);
}

/** Plus, and a seat paid each month or year: what they bought ends when their subscription does, not with one payment. */
const subscribed = (order: Order) =>
  order.kind === "plus" ||
  (order.kind === "seat" && recurs(order.priceKind) && order.provider === "stripe");

/** A payment's money, `refundedCents` of it in all, has gone back to its buyer: by a refund, or by a dispute the buyer won. */
export function moneyBackStmts(
  db: Db,
  order: Order,
  payment: OrderPayment,
  refundedCents: number,
  now: Date,
): Stmt[] {
  // First, while the order still says the payment bought nothing: such a payment is no leader's.
  const stmts = [
    leftLeadersRepo.noLeaderStmt(db, payment.id),
    ...paymentsRepo.refundedStmts(db, payment, refundedCents, now),
  ];
  // A store's figures are what reached Foxing after its cut, not what the buyer was charged, so no amount is said for them.
  const back = order.provider === "stripe" ? refundedCents - payment.refundedCents : null;
  const { userId } = order;
  if (userId)
    stmts.push(
      moneyBackNotice(db, { ...order, userId, paymentId: payment.id }, back, refundedCents),
    );
  if (refundedCents < payment.amountCents) return stmts;
  // Money that bought nothing has gone back.
  stmts.push(ordersRepo.setOrderStmt(db, order.id, { status: "refunded" }, ["expired"]));
  // Refunded in full, what was bought once ends. A gift of a month or year is one
  // payment, with no subscription to end it.
  if (!subscribed(order)) {
    stmts.push(ordersRepo.setOrderStmt(db, order.id, { status: "refunded" }, ["paid", "disputed"]));
    stmts.push(...boughtRepo.endStmts(db, order));
  }
  return stmts;
}

/** Writes a refund down: called with Stripe's event, and by the refund request itself so its answer is already true. */
export async function applyRefund(
  db: Db,
  paymentIntentId: string,
  stripeCents: number,
  now: Date,
): Promise<void> {
  await runBatch(db, await refundStmts(db, paymentIntentId, stripeCents, now));
}

/** Runs `run` for each row. One row's failure is logged and never stops the rest, so one bad row cannot hold up the others. */
export async function each<T>(
  what: string,
  rows: T[],
  id: (row: T) => string,
  run: (row: T) => unknown,
) {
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
 * Runs `run` for each payment this run can claim. A claim keeps a second run of the job off the same payment while this one is at
 * Stripe with it, and moves the payment to the back of the queue, so payments that keep failing never hold up the ones behind them.
 */
function eachClaimed<T extends { payment: OrderPayment }>(
  m: Money,
  what: string,
  rows: T[],
  clock: () => Date,
  run: (row: T) => unknown,
) {
  return each(
    what,
    rows,
    (r) => r.payment.id,
    async (row) => {
      const payment = await paymentsRepo.claimPayment(m.db, row.payment.id, clock());
      if (payment) await run({ ...row, payment });
    },
  );
}

/**
 * A payment for an order that was closed, or whose buyer was removed or gone, before the money arrived bought nothing: all of it
 * goes back and a monthly seat's subscription stops.
 */
async function refundUnseated(m: Money, payment: OrderPayment, order: Order, now: Date) {
  const intent = payment.stripePaymentIntentId;
  if (!intent) return;
  if (order.stripeSubscriptionId) await m.client.endSubscription(order.stripeSubscriptionId, "now");
  const refunded = await refundAtStripe(m, payment, payment.amountCents - payment.refundedCents);
  if (beforeTax(payment, refunded) < payment.amountCents)
    throw new Error(`Stripe would not refund ${intent}.`);
  await applyRefund(m.db, intent, refunded, now);
}

/**
 * Asks Stripe to give `cents` more of a payment back, with the tax on them, and returns what Stripe then says has gone back of it
 * in all, for the refund's own code to write down. Stripe is read rather than trusted to have done as asked: it may refuse (part has gone back
 * already, or a bank holds it), and an ask it has seen before (`key`) changes nothing.
 */
export async function refundAtStripe(
  m: Money,
  payment: Pick<
    OrderPayment,
    "id" | "stripePaymentIntentId" | "amountCents" | "taxCents" | "refundedCents"
  >,
  cents: number,
  key = `${payment.id}:${payment.amountCents}:${cents}`,
) {
  const intent = payment.stripePaymentIntentId;
  const gone = withTax(payment, payment.refundedCents);
  if (!intent || cents <= 0) return gone;
  const amountCents = refundAsk(payment, payment.refundedCents + cents);
  await m.client
    .createRefund({ paymentIntentId: intent, amountCents, idempotencyKey: `refund:${key}` })
    .catch((err) => {
      if (!(err instanceof StripeError && err.refused)) throw err;
    });
  return (await m.client.getPayment(intent)).refundedCents;
}

/**
 * Finishes one payment at Stripe. First its split is written, once: the card fee Stripe took, Foxing's fee, and the leader's share
 * less what they owe. Then the share is sent as a transfer tied to the charge and found again by it, so asking again can only ever
 * get the same transfer back.
 */
async function settle(m: Money, payment: OrderPayment, order: Order, now: Date): Promise<void> {
  const { db, client } = m;
  // A phone store's sale is already what the store pays, and its share is sent from Foxing's own balance once the store has paid.
  const paid = payment.stripePaymentIntentId
    ? await client.getPayment(payment.stripePaymentIntentId)
    : payment.payableAt && payment.payableAt <= now
      ? { cardFeeCents: 0, chargeId: null, transferGroup: `store_${payment.id}` }
      : null;
  if (!paid) return;
  let split = payment;
  if (split.transferCents === null) {
    // Stripe has not written the charge to the balance yet; the next run reads it.
    if (paid.cardFeeCents === null) return;
    const shared = payment.leaderId !== null || payment.leaderAccount !== null;
    await runBatch(
      db,
      paymentsRepo.splitStmts(
        db,
        payment,
        {
          cardFeeCents: paid.cardFeeCents,
          ...splitPayment(payment.amountCents, paid.cardFeeCents, shared, sharePercent(order)),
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
    if (account && account.status !== "enabled") return;
    // A leader who has deleted their Foxing account is still sent what was theirs, at the Stripe account that outlives it.
    const accountId = account?.stripeAccountId ?? split.leaderAccount;
    if (!accountId) {
      // Their account went between this payment's read and theirs: the deletion marks the payment with the Stripe account
      // that outlives it, so the next run sends the share there. Settled now, it would stay with Foxing.
      logEvent(
        "billing_leader_gone",
        { paymentId: split.id, cents: split.transferCents },
        { level: "error" },
      );
      return;
    }
    const transfer = await client.createTransfer({
      group: paid.transferGroup,
      accountId,
      amountCents: split.transferCents,
      currency: order.currency,
      chargeId: paid.chargeId,
      orderId: order.id,
      // Stripe answers a repeated key with its first answer, a refusal for want of balance included, so a store sale's key
      // changes each day; its group finds the transfer already made.
      idempotencyKey: `transfer:${split.id}${paid.chargeId ? "" : `:${Math.floor(now.getTime() / (24 * HOUR_MS))}`}`,
    });
    transferId = transfer.id;
  }
  await paymentsRepo.setSettled(db, split.id, transferId, now);
}

const HOUR_MS = 60 * 60_000;

/**
 * Takes back the leader's share of what was refunded. Stripe is asked first how much of the transfer it has already taken back, so a
 * reversal that happened but was never written down is counted, not repeated. Stripe only takes back what is in the leader's
 * available balance, and a share takes days to become available: while the money is still on its way the job waits and asks again
 * (the payout job holds it back meanwhile). Only what the leader's balance can no longer cover, because the share was kept for an
 * older debt or has already been paid out to their bank, becomes the leader's debt, which comes out of their next shares.
 */
async function reverse(m: Money, payment: OrderPayment, now: Date): Promise<void> {
  const { db, client } = m;
  const due = paymentsRepo.shareDue(payment);
  const transferId = payment.stripeTransferId;
  const transfer = transferId ? await client.getTransfer(transferId) : null;
  const reversed = Math.max(payment.reversedCents, transfer?.reversedCents ?? 0);
  const outstanding = Math.max(0, due - reversed - payment.debtCents);
  const ask = transferId ? Math.min(outstanding, (payment.transferCents ?? 0) - reversed) : 0;
  let took = 0;
  let debt = outstanding - ask;
  if (transferId && transfer && ask > 0) {
    // Stripe answers a repeated key with its first answer, a refusal included, so the key changes each hour the job must ask again.
    const hour = Math.floor(now.getTime() / HOUR_MS);
    const ok = await client.reverseTransfer({
      transferId,
      amountCents: ask,
      idempotencyKey: `reversal:${payment.id}:${reversed}:${ask}:${hour}`,
    });
    if (ok) took = ask;
    else {
      // Asked of the account the transfer went to, which outlives the leader's row here when they delete their Foxing account.
      const balance = await client.getLeaderBalance(transfer.accountId, transfer.currency);
      debt += Math.max(0, ask - Math.max(0, balance.availableCents + balance.pendingCents));
    }
  }
  await paymentsRepo.setReversed(db, payment, {
    reversedCents: reversed + took,
    debtCents: payment.debtCents + debt,
  });
}

/**
 * A leader deletes their account, after the reads nobody took over were canceled and refunded: the writes that go with the
 * deletion. Nothing is paid out here: readers of a read they handed over can still be refunded. Their Stripe account is kept, and
 * their payments marked with it, so the five-minute job still sends them shares not sent yet and takes refunded ones back, and the
 * payout job pays out what is left.
 */
export async function leaderLeaves(m: Money, userId: string, now = new Date()): Promise<Stmt[]> {
  const account = await paymentsRepo.getLeaderAccount(m.db, userId);
  return account ? leftLeadersRepo.leftStmts(m.db, account, now) : [];
}

/**
 * The five-minute job, and the only place money is moved after a payment: seats nobody paid for are freed, dead checkouts closed,
 * payments that bought nothing refunded, each payment's split written and its leader's share sent, and refunded shares taken back.
 */
export async function sweepPayments(m: Money, clock = () => new Date()) {
  const { db } = m;
  const now = clock();
  const seatsFreed = await paymentsRepo.releaseUnpaidSeats(db, now);
  const ordersExpired = await paymentsRepo.expireStaleOrders(db, now);
  const unseated = await paymentsRepo.listUnseatedPayments(db, SETTLE_BATCH);
  await eachClaimed(m, "unseated_refund", unseated, clock, (r) =>
    refundUnseated(m, r.payment, r.order, now),
  );
  const unsettled = await paymentsRepo.listUnsettledPayments(db, SETTLE_BATCH, clock());
  await eachClaimed(m, "settle", unsettled, clock, (r) => settle(m, r.payment, r.order, now));
  const refunded = await paymentsRepo.listPaymentsToReverse(db, SETTLE_BATCH);
  await eachClaimed(m, "reversal", refunded, clock, (r) => reverse(m, r.payment, now));
  return { seatsFreed, ordersExpired };
}
