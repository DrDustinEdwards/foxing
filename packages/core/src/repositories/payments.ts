// Leaders' accounts, and the money of each payment after it is paid: the card fee, the split, the leader's transfer, taking a
// refund's share back, and what the nightly compare reads. Like orders.ts, every write is conditional and can be replayed.
import { and, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { Db } from "../db";
import { clubMembers, clubs, leaderAccounts, orderPayments, orders } from "../schema";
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

export async function listEnabledLeaderAccounts(db: Db): Promise<LeaderAccountRow[]> {
  return db.select().from(leaderAccounts).where(eq(leaderAccounts.payoutsEnabled, true));
}

// Settling: the card fee, the split and the leader's transfer of each payment, and taking a refund's share back

export type PaymentToSettle = { payment: OrderPayment; order: Order; leaderId: string | null };

export async function listUnsettledPayments(db: Db, limit: number): Promise<PaymentToSettle[]> {
  return db
    .select({ payment: orderPayments, order: orders, leaderId: clubs.creatorId })
    .from(orderPayments)
    .innerJoin(orders, eq(orders.id, orderPayments.orderId))
    .leftJoin(clubs, eq(clubs.id, orders.clubId))
    .where(isNull(orderPayments.settledAt))
    .orderBy(orderPayments.paidAt)
    .limit(limit);
}

/** Payments whose leader still holds part of a refund: reversed < ceil(share * refunded / amount), compared without division. */
export async function listPaymentsToReverse(db: Db, limit: number): Promise<OrderPayment[]> {
  return db
    .select()
    .from(orderPayments)
    .where(
      and(
        isNotNull(orderPayments.stripeTransferId),
        sql`${orderPayments.reversedCents} * ${orderPayments.amountCents}
            < (${orderPayments.amountCents} - ${orderPayments.cardFeeCents} - ${orderPayments.feeCents}) * ${orderPayments.refundedCents}`,
      ),
    )
    .limit(limit);
}

/** Payments that bought nothing: the buyer was removed while paying, or the checkout had already been closed (its read was canceled). */
export async function listUnseatedPayments(db: Db) {
  return db
    .select({ payment: orderPayments, order: orders })
    .from(orderPayments)
    .innerJoin(orders, eq(orders.id, orderPayments.orderId))
    .leftJoin(
      clubMembers,
      and(eq(clubMembers.clubId, orders.clubId), eq(clubMembers.userId, orders.userId)),
    )
    .where(
      and(
        eq(orders.kind, "seat"),
        lt(orderPayments.refundedCents, orderPayments.amountCents),
        or(
          eq(orders.status, "expired"),
          and(
            inArray(orders.priceKind, ["once", "monthly"]),
            inArray(orders.status, ["paid", "past_due"]),
            eq(clubMembers.status, "banned"),
          ),
        ),
      ),
    )
    .limit(25);
}

export function settlePaymentStmts(
  db: Db,
  payment: OrderPayment,
  values: { cardFeeCents: number; feeCents: number; stripeTransferId: string | null },
  owed: { userId: string; takenCents: number } | null,
  now: Date,
): Stmt[] {
  const stmts: Stmt[] = [
    db
      .update(orderPayments)
      .set({ ...values, settledAt: now })
      .where(and(eq(orderPayments.id, payment.id), isNull(orderPayments.settledAt))),
    db
      .update(orders)
      .set({
        feeCents: sql`${orders.feeCents} + ${values.feeCents}`,
        cardFeeCents: sql`${orders.cardFeeCents} + ${values.cardFeeCents}`,
        updatedAt: now,
      })
      .where(eq(orders.id, payment.orderId)),
  ];
  if (owed && owed.takenCents > 0)
    stmts.push(
      db
        .update(leaderAccounts)
        .set({ owedCents: sql`${leaderAccounts.owedCents} - ${owed.takenCents}`, updatedAt: now })
        .where(eq(leaderAccounts.userId, owed.userId)),
    );
  return stmts;
}

export function reversedStmts(
  db: Db,
  payment: OrderPayment,
  dueCents: number,
  /** Stripe would not take the money back, so the read's leader owes it. */
  owed: boolean,
): Stmt[] {
  const stmts: Stmt[] = [
    db
      .update(orderPayments)
      .set({ reversedCents: dueCents })
      .where(
        and(
          eq(orderPayments.id, payment.id),
          eq(orderPayments.reversedCents, payment.reversedCents),
        ),
      ),
  ];
  if (owed)
    stmts.push(
      db
        .update(leaderAccounts)
        .set({
          owedCents: sql`${leaderAccounts.owedCents} + ${dueCents - payment.reversedCents}`,
          updatedAt: new Date(),
        })
        .where(
          eq(
            leaderAccounts.userId,
            db
              .select({ id: clubs.creatorId })
              .from(orders)
              .innerJoin(clubs, eq(clubs.id, orders.clubId))
              .where(eq(orders.id, payment.orderId)),
          ),
        ),
    );
  return stmts;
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
    .where(sql`${orderPayments.paidAt} >= ${since.getTime()}`)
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
