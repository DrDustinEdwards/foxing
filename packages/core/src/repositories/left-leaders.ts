// A leader who deleted their Foxing account: their Stripe account is kept until the payout job has paid out what it holds.
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db";
import { leftLeaders, orderPayments } from "../schema";
import type { LeaderAccountRow, Stmt } from "./orders";

export const list = (db: Db) => db.select().from(leftLeaders);

export const drop = (db: Db, accountId: string) =>
  db.delete(leftLeaders).where(eq(leftLeaders.stripeAccountId, accountId));

/** Written just before the account goes: the payments that were theirs are marked with their Stripe account, which outlives it. */
export function leftStmts(db: Db, account: LeaderAccountRow, now: Date): Stmt[] {
  const { stripeAccountId, currency } = account;
  return [
    db
      .insert(leftLeaders)
      .values({ stripeAccountId, currency, leftAt: now })
      .onConflictDoUpdate({ target: leftLeaders.stripeAccountId, set: { leftAt: now } }),
    db
      .update(orderPayments)
      .set({ leaderAccount: stripeAccountId })
      .where(eq(orderPayments.leaderId, account.userId)),
  ];
}

/** A payment that bought nothing is no leader's: they bear no part of its going back. */
export const noLeaderStmt = (db: Db, paymentId: string): Stmt =>
  db
    .update(orderPayments)
    .set({ leaderId: null, leaderAccount: null })
    .where(and(eq(orderPayments.id, paymentId), isNull(orderPayments.transferCents)));

/** The dispute's fee is added to what the leader of the payment bears. */
export const disputeFeeStmt = (db: Db, paymentId: string, cents: number): Stmt =>
  db
    .update(orderPayments)
    .set({ disputeFeeCents: sql`${orderPayments.disputeFeeCents} + ${cents}` })
    .where(
      and(
        eq(orderPayments.id, paymentId),
        sql`(${orderPayments.leaderId} IS NOT NULL OR ${orderPayments.leaderAccount} IS NOT NULL)`,
      ),
    );
