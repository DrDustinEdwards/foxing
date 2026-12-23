// A bank's dispute of a payment, as its payment row remembers it.
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../db";
import { orderPayments, orders } from "../schema";
import type { Order, Stmt } from "./orders";

/**
 * A bank's dispute of a payment opened: what it asks back is marked, and the order says disputed (Plus has no such state: its order
 * follows its subscription). Nothing is written when this dispute has been heard of already, so an opening that arrives after
 * its end opens nothing.
 */
export function openedStmts(
  db: Db,
  order: Order,
  paymentId: string,
  disputeId: string,
  cents: number,
): Stmt[] {
  const mark = db
    .update(orderPayments)
    .set({ disputedCents: cents, disputeId })
    .where(
      and(eq(orderPayments.id, paymentId), sql`${orderPayments.disputeId} IS NOT ${disputeId}`),
    );
  if (order.kind === "plus") return [mark];
  return [
    mark,
    db
      .update(orders)
      .set({ status: "disputed", updatedAt: new Date() })
      .where(
        and(
          eq(orders.id, order.id),
          inArray(orders.status, ["paid", "past_due"]),
          sql`EXISTS (SELECT 1 FROM order_payments p WHERE p.id = ${paymentId} AND p.dispute_id = ${disputeId}
            AND p.disputed_cents IS NOT NULL)`,
        ),
      ),
  ];
}

/** The bank has decided the dispute: nothing is asked back any more. An older dispute that ends leaves a newer one marked. */
export function closedStmt(db: Db, paymentId: string, disputeId: string): Stmt {
  return db
    .update(orderPayments)
    .set({ disputedCents: null, disputeId })
    .where(
      and(
        eq(orderPayments.id, paymentId),
        or(isNull(orderPayments.disputedCents), eq(orderPayments.disputeId, disputeId)),
      ),
    );
}
