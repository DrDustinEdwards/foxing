// What the nightly compare with Stripe reads, a page a night.
import { type SQL, and, count, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import type { Db } from "../db";
import { orderPayments, orders, profiles } from "../schema";
import type { Order } from "./orders";

/** Where tonight's page of `limit` begins: each night takes the page after, and the first follows the last. */
async function tonightsPage(
  db: Db,
  table: SQLiteTable,
  where: SQL | undefined,
  limit: number,
  night: number,
) {
  const [row] = await db.select({ n: count() }).from(table).where(where);
  return (night % Math.max(1, Math.ceil((row?.n ?? 0) / limit))) * limit;
}

export async function listPaymentsSince(db: Db, since: Date, limit: number, night: number) {
  const recent = and(
    gte(orderPayments.paidAt, since),
    isNotNull(orderPayments.stripePaymentIntentId),
  );
  return db
    .select()
    .from(orderPayments)
    .where(recent)
    .orderBy(desc(orderPayments.paidAt), orderPayments.id)
    .limit(limit)
    .offset(await tonightsPage(db, orderPayments, recent, limit, night));
}

export async function listLiveSubscriptions(
  db: Db,
  limit: number,
  night: number,
): Promise<Order[]> {
  const live = and(
    eq(orders.provider, "stripe"),
    isNotNull(orders.stripeSubscriptionId),
    inArray(orders.status, ["paid", "past_due"]),
  );
  return db
    .select()
    .from(orders)
    .where(live)
    .orderBy(orders.id)
    .limit(limit)
    .offset(await tonightsPage(db, orders, live, limit, night));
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
        sql`NOT EXISTS (SELECT 1 FROM orders o WHERE o.user_id = ${profiles.id} AND o.kind = 'plus' AND o.provider = 'stripe' AND o.status IN ('paid', 'past_due'))`,
      ),
    )
    .limit(limit);
}
