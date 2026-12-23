// Leaders' accounts, and the money of each payment after it is paid: the card fee, the split, the leader's transfer, taking a
// refund's share back, and what the nightly compare reads. Like orders.ts, every write is conditional and can be replayed.
import {
  and,
  desc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import type { Db } from "../db";
import {
  clubMembers,
  clubs,
  leaderAccounts,
  orderPayments,
  orders,
  profiles,
  user,
} from "../schema";
import type { LeaderAccountRow, Order, OrderPayment, Stmt } from "./orders";

// Leaders' accounts

export async function getLeaderAccount(db: Db, userId: string): Promise<LeaderAccountRow | null> {
  const [row] = await db
    .select()
    .from(leaderAccounts)
    .where(eq(leaderAccounts.userId, userId))
    .limit(1);
  return row ?? null;
}

export async function getLeaderAccountByStripeId(db: Db, accountId: string) {
  const [row] = await db
    .select()
    .from(leaderAccounts)
    .where(eq(leaderAccounts.stripeAccountId, accountId))
    .limit(1);
  return row ?? null;
}

export async function insertLeaderAccount(db: Db, userId: string, stripeAccountId: string) {
  await db.insert(leaderAccounts).values({ userId, stripeAccountId }).onConflictDoNothing();
}

export function setLeaderAccountStmt(
  db: Db,
  stripeAccountId: string,
  values: Partial<typeof leaderAccounts.$inferInsert>,
): Stmt {
  return db
    .update(leaderAccounts)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(leaderAccounts.stripeAccountId, stripeAccountId));
}

/**
 * Where a seat's money goes when this person leads: `house` for one of Foxing's administrators, whose reads keep their money with
 * Foxing; `leader` for a leader whose Stripe account can be paid; null for anyone else, who cannot sell a seat yet.
 */
export async function paysTo(
  db: Db,
  userId: string,
  isAdmin: (email: string) => boolean,
): Promise<"house" | "leader" | null> {
  const [leader] = await db
    .select({ email: user.email })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  if (leader && isAdmin(leader.email)) return "house";
  return (await getLeaderAccount(db, userId))?.status === "enabled" ? "leader" : null;
}

export async function listEnabledLeaderAccounts(db: Db): Promise<LeaderAccountRow[]> {
  return db.select().from(leaderAccounts).where(eq(leaderAccounts.payoutsEnabled, true));
}

/**
 * A read has a new leader: what its monthly seats and its open checkouts (a seat's, a ticket's, a gift's, a donation's) pay from
 * now on is shared with them, or stays with Foxing on a house read. Not a class's order with a buyer, which is a leader paying for
 * their own class.
 */
export async function setReadTransfer(db: Db, clubId: string, transfer: "leader" | "none") {
  await db
    .update(orders)
    .set({ transfer })
    .where(
      and(
        eq(orders.clubId, clubId),
        or(
          and(
            eq(orders.kind, "seat"),
            inArray(orders.priceKind, ["monthly", "yearly"]),
            inArray(orders.status, ["paid", "past_due", "disputed"]),
          ),
          and(
            eq(orders.status, "pending"),
            or(ne(orders.priceKind, "group"), isNull(orders.userId)),
          ),
        ),
      ),
    );
}

// What the five-minute job clears before it settles

/** Dated reads no leader has finished or canceled that still have a monthly seat charging. */
export async function listReadsStillCharging(db: Db) {
  const charging = db
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        eq(orders.clubId, clubs.id),
        isNotNull(orders.stripeSubscriptionId),
        inArray(orders.status, ["paid", "past_due"]),
      ),
    );
  return db
    .select()
    .from(clubs)
    .where(
      and(
        isNotNull(clubs.publishedAt),
        isNull(clubs.finishedAt),
        isNull(clubs.cancelledAt),
        eq(clubs.selfPaced, false),
        exists(charging),
      ),
    );
}

/** A held seat whose time to pay has passed goes back to `left`. */
export async function releaseUnpaidSeats(db: Db, now: Date): Promise<number> {
  const rows = await db
    .update(clubMembers)
    .set({ status: "left", payBy: null })
    .where(and(eq(clubMembers.status, "pending_payment"), lt(clubMembers.payBy, now)))
    .returning({ userId: clubMembers.userId });
  return rows.length;
}

/** A checkout Stripe never told us had expired: its session cannot outlive 24 hours. Invoices keep their own due date. */
export async function expireStaleOrders(db: Db, now: Date): Promise<number> {
  const rows = await db
    .update(orders)
    .set({ status: "expired" })
    .where(
      and(
        eq(orders.status, "pending"),
        isNull(orders.invoiceRef),
        lt(orders.createdAt, new Date(now.getTime() - 25 * 60 * 60_000)),
      ),
    )
    .returning({ id: orders.id });
  return rows.length;
}

// Settling: the card fee, the split and the leader's transfer of each payment, and taking a refund's share back

const share = sql`(${orderPayments.amountCents} - ${orderPayments.cardFeeCents} - ${orderPayments.feeCents})`;

/** How long one run's claim on a payment keeps other runs off it: shorter than the five minutes between runs. */
const CLAIM_MS = 4 * 60_000;

/**
 * Takes a payment up for this run, at the time it is taken and not the time the run began, and answers with the payment as it now
 * stands. Null when another run took it up moments ago.
 */
export async function claimPayment(db: Db, id: string, now: Date): Promise<OrderPayment | null> {
  const rows = await db
    .update(orderPayments)
    .set({ triedAt: now })
    .where(
      and(
        eq(orderPayments.id, id),
        or(
          isNull(orderPayments.triedAt),
          lte(orderPayments.triedAt, new Date(now.getTime() - CLAIM_MS)),
        ),
      ),
    )
    .returning();
  return rows[0] ?? null;
}

/**
 * What the leader of a payment must give back in all for what has been refunded of it, rounded up: their share of it and the card
 * fee on it, which Stripe keeps when a payment is refunded (https://docs.stripe.com/refunds), and Stripe's fee for a dispute its
 * buyer won. Nothing of a payment Foxing kept whole.
 */
export function shareDue(p: OrderPayment, refundedCents = p.refundedCents): number {
  const whole = p.amountCents - p.cardFeeCents - p.feeCents;
  if (whole <= 0) return 0;
  const back = (whole + p.cardFeeCents) * Math.min(refundedCents, p.amountCents);
  return Math.ceil(back / p.amountCents) + p.disputeFeeCents;
}

/**
 * What a leader must give back that Stripe has yet to take and that is not written off as debt: held back from payouts. A leader
 * who deleted their Foxing account is known by their Stripe account.
 */
export async function sumAwaitingReversal(db: Db, leaderId: string | null, account?: string) {
  const rows = await db
    .select()
    .from(orderPayments)
    .where(
      and(
        leaderId
          ? eq(orderPayments.leaderId, leaderId)
          : eq(orderPayments.leaderAccount, account ?? ""),
        isNotNull(orderPayments.settledAt),
        or(gt(orderPayments.refundedCents, 0), isNotNull(orderPayments.disputedCents)),
      ),
    );
  // What a bank is asking back may go back too: the share of it waits until the bank decides.
  return rows.reduce(
    (sum, p) =>
      sum +
      Math.max(
        0,
        shareDue(p, p.refundedCents + (p.disputedCents ?? 0)) - p.reversedCents - p.debtCents,
      ),
    0,
  );
}

/**
 * Payments not finished at Stripe, those never tried first, then the longest since tried. One whose leader cannot be paid yet is
 * left out, so it never holds up the rest; it comes back the day Stripe says the leader's account works. So is one whose order
 * was closed: it bought nothing and is going back to its buyer. So is one a bank is disputing, until the bank decides.
 */
export async function listUnsettledPayments(db: Db, limit: number, now: Date) {
  return db
    .select({ payment: orderPayments, order: orders })
    .from(orderPayments)
    .innerJoin(orders, eq(orders.id, orderPayments.orderId))
    .leftJoin(leaderAccounts, eq(leaderAccounts.userId, orderPayments.leaderId))
    .where(
      and(
        isNull(orderPayments.settledAt),
        isNull(orderPayments.disputedCents),
        ne(orders.status, "expired"),
        or(isNull(orderPayments.payableAt), lte(orderPayments.payableAt, now)),
        or(
          isNull(orderPayments.leaderId),
          eq(leaderAccounts.status, "enabled"),
          gte(orderPayments.refundedCents, orderPayments.amountCents),
        ),
      ),
    )
    .orderBy(orderPayments.triedAt, orderPayments.paidAt)
    .limit(limit);
}

/**
 * Writes one payment's split, once: the card fee, Foxing's fee, and what goes to the leader. What the leader owes for earlier refunds
 * (their payments' debt, less what was already kept from their shares) is kept from this share in the same statement, so two payments
 * settled at once cannot both keep it. The order's totals follow its payments.
 */
export function splitStmts(
  db: Db,
  payment: OrderPayment,
  split: { cardFeeCents: number; feeCents: number; leaderCents: number },
  now: Date,
): Stmt[] {
  const owed = sql`(SELECT coalesce(sum(p.debt_cents - (p.amount_cents - p.card_fee_cents - p.fee_cents - p.transfer_cents)), 0)
    FROM order_payments p WHERE (p.leader_id = ${payment.leaderId} OR p.leader_account = ${payment.leaderAccount})
    AND p.transfer_cents IS NOT NULL)`;
  // Given back in full before its share was sent: nothing is sent, and what the leader bears of it is owed at once.
  const gone = payment.refundedCents >= payment.amountCents && split.leaderCents > 0;
  return [
    db
      .update(orderPayments)
      .set({
        cardFeeCents: split.cardFeeCents,
        feeCents: split.feeCents,
        transferCents: gone
          ? 0
          : sql`${split.leaderCents} - min(${split.leaderCents}, max(0, ${owed}))`,
        ...(gone
          ? { debtCents: sql`${split.leaderCents + split.cardFeeCents} + dispute_fee_cents` }
          : {}),
      })
      .where(and(eq(orderPayments.id, payment.id), isNull(orderPayments.transferCents))),
    db
      .update(orders)
      .set({
        feeCents: sql`(SELECT coalesce(sum(fee_cents), 0) FROM order_payments WHERE order_id = ${payment.orderId})`,
        cardFeeCents: sql`(SELECT coalesce(sum(card_fee_cents), 0) FROM order_payments WHERE order_id = ${payment.orderId})`,
        updatedAt: now,
      })
      .where(eq(orders.id, payment.orderId)),
  ];
}

export async function getPayment(db: Db, id: string): Promise<OrderPayment | null> {
  const [row] = await db.select().from(orderPayments).where(eq(orderPayments.id, id)).limit(1);
  return row ?? null;
}

export async function setSettled(db: Db, id: string, transferId: string | null, now: Date) {
  await db
    .update(orderPayments)
    .set({ stripeTransferId: transferId, settledAt: now })
    .where(and(eq(orderPayments.id, id), isNull(orderPayments.settledAt)));
}

/** Settled payments whose leader has not yet given back all that `shareDue` says of a refund. */
export async function listPaymentsToReverse(db: Db, limit: number) {
  return db
    .select({ payment: orderPayments })
    .from(orderPayments)
    .where(
      and(
        isNotNull(orderPayments.settledAt),
        sql`${share} > 0`,
        sql`(${orderPayments.reversedCents} + ${orderPayments.debtCents} - ${orderPayments.disputeFeeCents}) * ${orderPayments.amountCents}
            < (${share} + ${orderPayments.cardFeeCents}) * ${orderPayments.refundedCents}`,
      ),
    )
    .orderBy(orderPayments.triedAt, orderPayments.paidAt)
    .limit(limit);
}

/** What was taken back at Stripe and what the leader owes instead, written only if nobody else has written since `payment` was read. */
export async function setReversed(
  db: Db,
  payment: OrderPayment,
  values: { reversedCents: number; debtCents: number },
) {
  await db
    .update(orderPayments)
    .set(values)
    .where(
      and(
        eq(orderPayments.id, payment.id),
        eq(orderPayments.reversedCents, payment.reversedCents),
        eq(orderPayments.debtCents, payment.debtCents),
      ),
    );
}

/** Payments that bought nothing: the order had closed, or its buyer had been removed, before the money arrived. */
export async function listUnseatedPayments(db: Db, limit: number) {
  return db
    .select({ payment: orderPayments, order: orders })
    .from(orderPayments)
    .innerJoin(orders, eq(orders.id, orderPayments.orderId))
    .where(
      and(
        ne(orders.kind, "plus"),
        eq(orders.status, "expired"),
        isNotNull(orderPayments.stripePaymentIntentId),
        lt(orderPayments.refundedCents, orderPayments.amountCents),
      ),
    )
    .orderBy(orderPayments.triedAt, orderPayments.paidAt)
    .limit(limit);
}

/** A refund Stripe reports: the payment's total rises to it, never falls, and the order's total follows its payments. */
export function refundedStmts(
  db: Db,
  payment: OrderPayment,
  refundedCents: number,
  now: Date,
): Stmt[] {
  return [
    db
      .update(orderPayments)
      .set({ refundedCents })
      .where(and(eq(orderPayments.id, payment.id), lt(orderPayments.refundedCents, refundedCents))),
    db
      .update(orders)
      .set({
        refundedCents: sql`(SELECT coalesce(sum(refunded_cents), 0) FROM order_payments WHERE order_id = ${payment.orderId})`,
        updatedAt: now,
      })
      .where(eq(orders.id, payment.orderId)),
  ];
}

// The nightly compare

export async function listPaymentsSince(db: Db, since: Date, limit: number) {
  return db
    .select()
    .from(orderPayments)
    .where(
      sql`${orderPayments.paidAt} >= ${since.getTime()} AND stripe_payment_intent_id IS NOT NULL`,
    )
    .orderBy(desc(orderPayments.paidAt))
    .limit(limit);
}

export async function listLiveSubscriptions(db: Db, limit: number): Promise<Order[]> {
  return db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.provider, "stripe"),
        isNotNull(orders.stripeSubscriptionId),
        or(eq(orders.status, "paid"), eq(orders.status, "past_due")),
      ),
    )
    .orderBy(orders.updatedAt)
    .limit(limit);
}

/** Readers whose Plus was bought at Stripe before orders existed: on Plus, with a Stripe customer and no Stripe Plus order. */
export async function listPlusWithoutOrder(db: Db, limit: number) {
  return db
    .select({ id: profiles.id, customerId: profiles.stripeCustomerId })
    .from(profiles)
    .where(
      and(
        eq(profiles.subscriptionTier, "plus"),
        isNotNull(profiles.stripeCustomerId),
        sql`NOT EXISTS (SELECT 1 FROM orders o WHERE o.user_id = ${profiles.id} AND o.kind = 'plus' AND o.status IN ('paid', 'past_due'))`,
      ),
    )
    .limit(limit);
}

// A read's or a club's money, for its leader

export async function listOrdersForRead(
  db: Db,
  clubId: string,
  before: number | null,
  limit: number,
): Promise<Order[]> {
  return db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.clubId, clubId),
        sql`${orders.status} NOT IN ('pending', 'expired')`,
        before === null ? undefined : lt(orders.createdAt, new Date(before)),
      ),
    )
    .orderBy(desc(orders.createdAt))
    .limit(limit);
}

/**
 * A read's money. The leader's share of a payment counts once it is settled; until then it is `unsettledCents`. What was taken back
 * from them for refunds is `takenBackCents`. So gross, less the two fees, the unsettled and the taken back, is always the net.
 */
export async function sumOrdersForRead(db: Db, clubId: string) {
  const ofRead = eq(orders.clubId, clubId);
  const [[seats], [money]] = await Promise.all([
    db
      .select({ paidSeats: sql<number>`coalesce(sum(${orders.seatCount}), 0)` })
      .from(orders)
      .where(
        and(
          ofRead,
          inArray(orders.status, ["paid", "past_due"]),
          or(eq(orders.kind, "seat"), isNotNull(orders.forUserId)),
          // Of the months a reader has bought ahead in a phone app, one seat.
          sql`NOT (orders.kind = 'seat' AND orders.provider != 'stripe' AND EXISTS (SELECT 1 FROM orders o WHERE o.club_id = orders.club_id AND o.user_id = orders.user_id
            AND o.kind = 'seat' AND o.status = 'paid' AND o.provider != 'stripe' AND o.period_end > orders.period_end))`,
        ),
      ),
    db
      .select({
        grossCents: sql<number>`coalesce(sum(${orderPayments.amountCents}), 0)`,
        cardFeeCents: sql<number>`coalesce(sum(${orderPayments.cardFeeCents}), 0)`,
        foxingFeeCents: sql<number>`coalesce(sum(${orderPayments.feeCents}), 0)`,
        refundedCents: sql<number>`coalesce(sum(${orderPayments.refundedCents}), 0)`,
        recoveredCents: sql<number>`coalesce(sum(case when ${orderPayments.recovered}
          then ${orderPayments.amountCents} - ${orderPayments.refundedCents} else 0 end), 0)`,
        unsettledCents: sql<number>`coalesce(sum(case when ${orderPayments.settledAt} is null
          then ${share} else 0 end), 0)`,
        takenBackCents: sql<number>`coalesce(sum(case when ${orderPayments.settledAt} is null then 0
          else ${orderPayments.reversedCents} + ${orderPayments.debtCents} end), 0)`,
        netCents: sql<number>`coalesce(sum(case when ${orderPayments.settledAt} is null then 0
          else ${share} - ${orderPayments.reversedCents} - ${orderPayments.debtCents} end), 0)`,
      })
      .from(orderPayments)
      .innerJoin(orders, eq(orders.id, orderPayments.orderId))
      .where(and(ofRead, or(ne(orders.status, "expired"), eq(orders.provider, "stripe")))),
  ]);
  return { ...seats, ...money };
}
