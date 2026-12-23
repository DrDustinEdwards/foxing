// Plus, wherever it was bought: the one place the tier is written, and the orders a phone store's subscription makes.
import { and, desc, eq, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { Db } from "../db";
import { orders, profiles } from "../schema";
import { type Order, type Stmt, CANCELED } from "./orders";

const STORES = ["apple", "google"];

const plusTier = (userId: string) => sql`CASE WHEN EXISTS (
  SELECT 1 FROM orders WHERE user_id = ${userId} AND kind = 'plus' AND status IN ('paid', 'past_due')
) THEN 'plus' ELSE 'free' END`;

/**
 * The one place the Plus tier is written. Plus is on while any of the reader's Plus orders, from Stripe or a phone store, is paid or
 * still being retried; `status` and `periodEnd` describe the order that just changed.
 */
export function plusTierStmt(db: Db, userId: string, status: string, periodEnd: Date | null): Stmt {
  return db
    .update(profiles)
    .set({
      subscriptionTier: plusTier(userId),
      subscriptionStatus: status,
      subscriptionPeriodEnd: periodEnd,
      updatedAt: new Date(),
    })
    .where(eq(profiles.id, userId));
}

/** The tier alone, from the reader's orders, when no one order's status is the news. */
export function plusTierStatusStmt(db: Db, userId: string): Stmt {
  return db
    .update(profiles)
    .set({ subscriptionTier: plusTier(userId), updatedAt: new Date() })
    .where(eq(profiles.id, userId));
}

/** A store account's Plus orders go to the reader who now holds its purchases, if that reader exists. */
export function moveStoreOrdersStmt(db: Db, from: string[], to: string): Stmt {
  return db
    .update(orders)
    .set({ userId: to, updatedAt: new Date() })
    .where(
      and(
        inArray(orders.userId, from),
        eq(orders.kind, "plus"),
        inArray(orders.provider, STORES),
        sql`EXISTS (SELECT 1 FROM profiles WHERE id = ${to})`,
      ),
    );
}

/** Stripe bills one Plus subscription per reader: orders for any other one have ended, whatever their last event said. */
export function endOtherPlusStmt(db: Db, userId: string, subscriptionId: string): Stmt {
  return db
    .update(orders)
    .set({ status: CANCELED, updatedAt: new Date() })
    .where(
      and(
        eq(orders.userId, userId),
        eq(orders.kind, "plus"),
        eq(orders.provider, "stripe"),
        inArray(orders.status, ["paid", "past_due"]),
        sql`${orders.stripeSubscriptionId} IS NOT ${subscriptionId}`,
      ),
    );
}

/** Where the reader's Plus was bought, so settings opens the right place to manage it. */
export async function plusProvider(db: Db, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ provider: orders.provider })
    .from(orders)
    .where(
      and(
        eq(orders.userId, userId),
        eq(orders.kind, "plus"),
        inArray(orders.status, ["paid", "past_due"]),
      ),
    )
    .orderBy(desc(orders.createdAt))
    .limit(1);
  return row?.provider ?? null;
}

/** A phone store's Plus order, made or brought up to date: one row per store subscription. */
export function storeOrderStmt(
  db: Db,
  values: typeof orders.$inferInsert & { providerRef: string },
): Stmt {
  const { status, periodEnd, endsAtPeriodEnd, updatedAt } = values;
  return db
    .insert(orders)
    .values(values)
    .onConflictDoUpdate({
      target: [orders.provider, orders.providerRef],
      // The buyer too, when the row has lost its own: someone who deleted their account and came back still pays the store.
      set: {
        status,
        periodEnd,
        endsAtPeriodEnd,
        updatedAt,
        userId: sql`coalesce(${orders.userId}, excluded.user_id)`,
      },
      setWhere: sql`${orders.updatedAt} <= excluded.updated_at`,
    });
}

/** Phone-store Plus orders whose paid time ended before `before` and were never renewed or ended. */
export async function listLapsedStoreOrders(db: Db, before: Date): Promise<Order[]> {
  return db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.kind, "plus"),
        inArray(orders.provider, STORES),
        inArray(orders.status, ["paid", "past_due"]),
        lt(orders.periodEnd, before),
      ),
    )
    .limit(100);
}

// What a phone store sells besides Plus: a seat, dues, a gift, a donation or a ticket, each one payment that never renews.

/** The order a store's sale pays for: the buyer's newest one at that price in that store that no sale has paid yet. */
export async function storeOrderToPay(db: Db, userId: string, provider: string, cents: number) {
  const [row] = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.userId, userId),
        eq(orders.provider, provider),
        eq(orders.amountCents, cents),
        ne(orders.kind, "plus"),
        isNull(orders.providerRef),
        inArray(orders.status, ["pending", "expired"]),
      ),
    )
    .orderBy(desc(orders.createdAt))
    .limit(1);
  return row ?? null;
}

/** When the month or year a reader bought in a phone app for this seat runs out; null when no such purchase is paid. */
export async function storeSeatEnd(db: Db, clubId: string, userId: string): Promise<Date | null> {
  const [row] = await db
    .select({ end: sql<number | null>`max(${orders.periodEnd})` })
    .from(orders)
    .where(
      and(
        eq(orders.clubId, clubId),
        eq(orders.userId, userId),
        eq(orders.kind, "seat"),
        eq(orders.status, "paid"),
        inArray(orders.provider, STORES),
      ),
    );
  return row?.end ? new Date(row.end) : null;
}

/** Paid orders whose time has run out with nothing to renew them: a claimed gift of a month or year, and a seat bought in a phone app. */
export async function listPaidTimeOver(db: Db, now: Date): Promise<Order[]> {
  return db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.status, "paid"),
        lt(orders.periodEnd, now),
        or(
          and(eq(orders.kind, "gift"), isNotNull(orders.forUserId)),
          and(eq(orders.kind, "seat"), inArray(orders.provider, STORES)),
        ),
      ),
    )
    .limit(100);
}
