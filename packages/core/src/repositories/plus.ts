// Plus, wherever it was bought: the one place the tier is written, and the orders a phone store's subscription makes.
import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { type Db, inList } from "../db";
import { orders, profiles } from "../schema";
import { type Order, type Stmt, CANCELED, seatOrderOf } from "./orders";

const STORES = ["apple", "google"];

const plusTier = (userId: string) => sql`CASE WHEN EXISTS (
  SELECT 1 FROM orders WHERE user_id = ${userId} AND kind = 'plus' AND status IN ('paid', 'past_due')
) THEN 'plus' ELSE 'free' END`;

/**
 * The one place the Plus tier is written. Plus is on while any of the reader's Plus orders, from Stripe or a phone store, is paid or
 * still being retried; `status` and `periodEnd` describe the order that just changed, and `when` says that it did.
 */
export function plusTierStmt(
  db: Db,
  userId: string,
  status: string,
  periodEnd: Date | null,
  when?: SQL,
): Stmt {
  return db
    .update(profiles)
    .set({
      subscriptionTier: plusTier(userId),
      subscriptionStatus: status,
      subscriptionPeriodEnd: periodEnd,
      updatedAt: new Date(),
    })
    .where(and(eq(profiles.id, userId), when));
}

/** The tier alone, from the reader's orders, when no one order's status is the news. */
export function plusTierStatusStmt(db: Db, userId: string): Stmt {
  return db
    .update(profiles)
    .set({ subscriptionTier: plusTier(userId), updatedAt: new Date() })
    .where(eq(profiles.id, userId));
}

/**
 * A store account's Plus orders, in the store the news came from, go to the reader who now holds its purchases, if that reader
 * exists. `updatedAt` stays the time of the order's last event, so an event the store sends late is still weighed against it.
 */
export function moveStoreOrdersStmt(db: Db, from: string[], to: string, provider: string): Stmt {
  return db
    .update(orders)
    .set({ userId: to })
    .where(
      and(
        inList(orders.userId, from),
        eq(orders.kind, "plus"),
        eq(orders.provider, provider),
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

/** The order the reader's Plus runs on: where it was bought, so settings opens the right place to manage it, and whether it ends with the time paid for. */
export async function plusOrder(db: Db, userId: string) {
  const [row] = await db
    .select({ provider: orders.provider, ends: orders.endsAtPeriodEnd })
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
  return row ?? null;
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

/**
 * The order a store's sale pays for, among the buyer's at that price in that store that no sale has paid yet: the one the app named
 * as it paid, or else the newest.
 */
export async function storeOrderToPay(
  db: Db,
  userId: string,
  provider: string,
  cents: number,
  named: string | null,
) {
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
    // The one still open before one given up on, then the one the app asked about last.
    .orderBy(
      sql`${orders.id} = ${named} DESC`,
      sql`${orders.status} = 'pending' DESC`,
      desc(orders.updatedAt),
    )
    .limit(1);
  return row ?? null;
}

/**
 * Whether the buyer of this store order already holds what it is for under another order: a ticket to the same meeting, or the same
 * seat, bought or given. Months bought ahead in a phone app are the one thing that stacks.
 */
export async function hasAlready(db: Db, order: Order): Promise<boolean> {
  const userId = order.userId ?? "";
  const held = inArray(orders.status, ["paid", "past_due", "disputed"]);
  const same =
    order.kind === "ticket"
      ? and(eq(orders.userId, userId), eq(orders.meetingId, order.meetingId ?? ""))
      : order.kind === "seat"
        ? and(
            eq(orders.clubId, order.clubId ?? ""),
            seatOrderOf(userId),
            order.priceKind === "once"
              ? undefined
              : or(eq(orders.provider, "stripe"), eq(orders.kind, "gift")),
          )
        : null;
  if (!same) return false;
  const rows = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(same, held, ne(orders.id, order.id)))
    .limit(1);
  return rows.length > 0;
}

/** Closes the buyer's other open checkout for the same seat or ticket, which the unique index lets only one order hold. */
export function closeOtherCheckoutStmt(db: Db, order: Order): Stmt {
  return db
    .update(orders)
    .set({ status: "expired", updatedAt: new Date() })
    .where(
      and(
        eq(orders.userId, order.userId ?? ""),
        eq(orders.status, "pending"),
        ne(orders.id, order.id),
        order.meetingId
          ? eq(orders.meetingId, order.meetingId)
          : and(eq(orders.kind, "seat"), eq(orders.clubId, order.clubId ?? "")),
      ),
    );
}

/**
 * A refunded month or year gives back the time it had left: the reader's later ones in the same seat end that much sooner. The
 * refunded order's end is read here, not before, so two refunds at once each take their own.
 */
export function storeTimeBackStmt(db: Db, order: Order, paymentId: string, ms: number, now: Date) {
  const end = sql`(SELECT r.period_end FROM orders r WHERE r.id = ${order.id})`;
  return db
    .update(orders)
    .set({
      periodEnd: sql`${orders.periodEnd} - min(${ms}, max(0, ${end} - ${now.getTime()}))`,
      updatedAt: now,
    })
    .where(
      and(
        eq(orders.clubId, order.clubId ?? ""),
        eq(orders.userId, order.userId ?? ""),
        eq(orders.kind, "seat"),
        eq(orders.status, "paid"),
        inArray(orders.provider, STORES),
        gt(orders.periodEnd, end),
        sql`EXISTS (SELECT 1 FROM order_payments WHERE id = ${paymentId} AND refunded_cents < amount_cents)`,
      ),
    );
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
