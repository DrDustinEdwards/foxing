// An order as the apps see it. orders.ts opens and refunds orders; this only reads them.
import type * as W from "@foxing/types";
import { withTax } from "../billing";
import type { Db } from "../db";
import { ordersRepo } from "../repositories";
import type { Order } from "../repositories/orders";
import { type RefundAsk, refundFacts, refundable } from "./refund-rule";
import { bookRefs } from "./release-books";

function view(order: Order, refundableNow: number, books: W.BookRef[]): W.Order {
  return {
    id: order.id,
    kind: order.kind as W.Order["kind"],
    readId: order.clubId,
    meetingId: order.meetingId,
    book: books.find((b) => b.id === order.bookId) ?? null,
    provider: order.provider as W.Order["provider"],
    storeOwesRefund:
      order.provider !== "stripe" && order.status === "expired" && order.providerRef !== null,
    price: {
      cents: Math.round(order.amountCents / order.seatCount),
      currency: order.currency,
      kind: order.priceKind as W.Order["price"]["kind"],
    },
    seatCount: order.seatCount,
    status: order.status as W.OrderStatus,
    refundedCents: order.refundedCents,
    refundableCents: refundableNow,
    periodEnd: order.periodEnd?.getTime() ?? null,
    endsAtPeriodEnd: order.endsAtPeriodEnd,
    createdAt: order.createdAt.getTime(),
  };
}

/** Orders as the apps see them, with what `by` could have refunded now. */
export async function orderViews(
  db: Db,
  rows: Order[],
  by: RefundAsk,
  now = new Date(),
): Promise<W.Order[]> {
  const payments = await ordersRepo.listPayments(
    db,
    rows.map((o) => o.id),
  );
  const refs = await bookRefs(db, rows);
  const facts = refundFacts(db, now);
  // Newest first, so the first payment found for an order is its newest.
  return Promise.all(
    rows.map(async (order) => {
      const payment = payments.find((p) => p.orderId === order.id) ?? null;
      // A store's sale is the store's to give back.
      const cents =
        order.provider === "stripe" ? await refundable(db, order, payment, by, now, facts) : 0;
      // With its tax: what goes back to the card.
      return view(order, payment ? withTax(payment, cents) : cents, refs);
    }),
  );
}
