// Orders, their payments and leaders' accounts. Stripe is the record of the money and these rows are Foxing's copy, so every change
// here is a conditional write ("paid where pending") that can be replayed, and a webhook's writes go in one batch with its event id.
import { and, desc, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { Db } from "../db";
import {
  billingEvents,
  clubMembers,
  clubs,
  leaderAccounts,
  notifications,
  orderPayments,
  orders,
  profiles,
  readChapters,
  readerChapters,
} from "../schema";

export type Order = typeof orders.$inferSelect;
export type OrderPayment = typeof orderPayments.$inferSelect;
export type LeaderAccountRow = typeof leaderAccounts.$inferSelect;
export type Stmt = BatchItem<"sqlite">;

/** The order status of a subscription that has ended, spelled as the stored rows and the contract spell it. */
export const CANCELED = "cancelled"; // codespell:ignore

/** Runs the statements as one transaction; nothing is written when any of them fails. */
export async function runBatch(db: Db, stmts: Stmt[]): Promise<void> {
  if (stmts.length > 0) await db.batch(stmts as [Stmt, ...Stmt[]]);
}

export async function eventSeen(db: Db, eventId: string): Promise<boolean> {
  const rows = await db
    .select({ id: billingEvents.id })
    .from(billingEvents)
    .where(eq(billingEvents.id, eventId))
    .limit(1);
  return rows.length > 0;
}

/** A plain insert, so a second delivery of the event fails its whole batch. */
export function recordEvent(db: Db, id: string, type: string): Stmt {
  return db.insert(billingEvents).values({ id, type });
}

export async function getOrder(db: Db, id: string): Promise<Order | null> {
  const [row] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
  return row ?? null;
}

export async function getOrderBySubscription(db: Db, subscriptionId: string) {
  const [row] = await db
    .select()
    .from(orders)
    .where(eq(orders.stripeSubscriptionId, subscriptionId))
    .limit(1);
  return row ?? null;
}

export async function getOrderByInvoice(db: Db, invoiceId: string): Promise<Order | null> {
  const [row] = await db.select().from(orders).where(eq(orders.invoiceRef, invoiceId)).limit(1);
  return row ?? null;
}

export async function getOrderByProviderRef(db: Db, provider: string, ref: string) {
  const [row] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.provider, provider), eq(orders.providerRef, ref)))
    .limit(1);
  return row ?? null;
}

export async function listOrdersForUser(db: Db, userId: string): Promise<Order[]> {
  return db
    .select()
    .from(orders)
    .where(and(eq(orders.userId, userId), sql`${orders.status} NOT IN ('pending', 'expired')`))
    .orderBy(desc(orders.createdAt));
}

/** The buyer's open checkout for one thing: a read's seat, or Plus when `clubId` is null. */
export async function getPendingOrder(db: Db, userId: string, clubId: string | null) {
  const [row] = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.userId, userId),
        eq(orders.status, "pending"),
        clubId ? and(eq(orders.kind, "seat"), eq(orders.clubId, clubId)) : eq(orders.kind, "plus"),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** A person's newest order that still gives a seat in the read. */
export async function getSeatOrder(db: Db, clubId: string, userId: string): Promise<Order | null> {
  const [row] = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.clubId, clubId),
        eq(orders.userId, userId),
        eq(orders.kind, "seat"),
        inArray(orders.status, ["paid", "past_due", "disputed"]),
      ),
    )
    .orderBy(desc(orders.createdAt))
    .limit(1);
  return row ?? null;
}

/** Every order of a read that holds money or may still take it. */
export async function listLiveOrdersForRead(db: Db, clubId: string): Promise<Order[]> {
  return db
    .select()
    .from(orders)
    .where(and(eq(orders.clubId, clubId), inArray(orders.status, ["pending", "paid", "past_due"])));
}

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

/** A read's money. The leader's share of a payment is known once it is settled; what was taken back for refunds comes off it. */
export async function sumOrdersForRead(db: Db, clubId: string) {
  const ofRead = eq(orders.clubId, clubId);
  const [[seats], [money]] = await Promise.all([
    db
      .select({ paidSeats: sql<number>`coalesce(sum(${orders.seatCount}), 0)` })
      .from(orders)
      .where(and(ofRead, inArray(orders.status, ["paid", "past_due"]))),
    db
      .select({
        grossCents: sql<number>`coalesce(sum(${orderPayments.amountCents}), 0)`,
        cardFeeCents: sql<number>`coalesce(sum(${orderPayments.cardFeeCents}), 0)`,
        foxingFeeCents: sql<number>`coalesce(sum(${orderPayments.feeCents}), 0)`,
        refundedCents: sql<number>`coalesce(sum(${orderPayments.refundedCents}), 0)`,
        netCents: sql<number>`coalesce(sum(case when ${orderPayments.settledAt} is null then 0
          else ${orderPayments.amountCents} - ${orderPayments.cardFeeCents} - ${orderPayments.feeCents} - ${orderPayments.reversedCents} end), 0)`,
      })
      .from(orderPayments)
      .innerJoin(orders, eq(orders.id, orderPayments.orderId))
      .where(ofRead),
  ]);
  return { ...seats, ...money };
}

export async function insertOrder(db: Db, values: typeof orders.$inferInsert): Promise<Order> {
  const [row] = await db.insert(orders).values(values).returning();
  return row;
}

export function insertOrderStmt(db: Db, values: typeof orders.$inferInsert): Stmt {
  return db.insert(orders).values(values).onConflictDoNothing();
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
      set: { status, periodEnd, endsAtPeriodEnd, updatedAt },
      setWhere: sql`${orders.updatedAt} <= excluded.updated_at`,
    });
}

export async function setOrder(
  db: Db,
  id: string,
  values: Partial<typeof orders.$inferInsert>,
  whereStatus?: string,
): Promise<boolean> {
  const rows = await db
    .update(orders)
    .set({ ...values, updatedAt: new Date() })
    .where(and(eq(orders.id, id), whereStatus ? eq(orders.status, whereStatus) : undefined))
    .returning({ id: orders.id });
  return rows.length > 0;
}

export function setOrderStmt(
  db: Db,
  id: string,
  values: Partial<typeof orders.$inferInsert>,
  whereStatuses: string[],
): Stmt {
  return db
    .update(orders)
    .set({ ...values, updatedAt: new Date() })
    .where(and(eq(orders.id, id), inArray(orders.status, whereStatuses)));
}

export async function listPayments(db: Db, orderIds: string[]): Promise<OrderPayment[]> {
  if (orderIds.length === 0) return [];
  return db
    .select()
    .from(orderPayments)
    .where(inArray(orderPayments.orderId, orderIds))
    .orderBy(desc(orderPayments.paidAt));
}

export async function getPaymentByIntent(db: Db, paymentIntentId: string) {
  const [row] = await db
    .select({ payment: orderPayments, order: orders })
    .from(orderPayments)
    .innerJoin(orders, eq(orders.id, orderPayments.orderId))
    .where(eq(orderPayments.stripePaymentIntentId, paymentIntentId))
    .limit(1);
  return row ?? null;
}

export function insertPaymentStmt(db: Db, values: typeof orderPayments.$inferInsert): Stmt {
  return db
    .insert(orderPayments)
    .values(values)
    .onConflictDoNothing({ target: orderPayments.stripePaymentIntentId });
}

// Seats

/** The seat states that take one of a read's seats. */
const HOLDS_A_SEAT = sql`('active', 'past_due', 'pending_payment')`;

/**
 * Holds a seat for someone on their way to pay: one statement, so the last seat cannot go to two people. False when the read is full
 * or the person's seat is in a state that may not pay (banned, waiting for approval, already seated).
 */
export async function holdSeat(
  db: Db,
  seat: {
    clubId: string;
    userId: string;
    payBy: Date;
    ownCopy: boolean;
    shareEmail: boolean;
  },
): Promise<boolean> {
  const payBy = seat.payBy.getTime();
  const sharedAt = seat.shareEmail ? Date.now() : null;
  const rows = await db.all<{ status: string }>(sql`
    INSERT INTO club_members (club_id, user_id, status, role, pay_by, own_copy, share_email, share_email_at)
    SELECT ${seat.clubId}, ${seat.userId}, 'pending_payment', 'member', ${payBy}, ${seat.ownCopy}, ${seat.shareEmail}, ${sharedAt}
    WHERE (SELECT max_members FROM clubs WHERE id = ${seat.clubId}) IS NULL
       OR (SELECT count(*) FROM club_members
            WHERE club_id = ${seat.clubId} AND user_id != ${seat.userId} AND status IN ${HOLDS_A_SEAT})
          < (SELECT max_members FROM clubs WHERE id = ${seat.clubId})
    ON CONFLICT (club_id, user_id) DO UPDATE SET
      status = 'pending_payment',
      pay_by = max(coalesce(club_members.pay_by, 0), excluded.pay_by),
      own_copy = excluded.own_copy,
      share_email = excluded.share_email,
      share_email_at = excluded.share_email_at
    WHERE club_members.status IN ('left', 'invited', 'ended', 'pending_payment')
    RETURNING status`);
  return rows.length > 0;
}

/** Gives the buyer of a still-pending order their seat. A removed person stays removed. */
function seatPaidStmt(db: Db, order: Order & { clubId: string; userId: string }, now: Date): Stmt {
  return db
    .insert(clubMembers)
    .values({ clubId: order.clubId, userId: order.userId, status: "active", joinedAt: now })
    .onConflictDoUpdate({
      target: [clubMembers.clubId, clubMembers.userId],
      set: {
        status: "active",
        payBy: null,
        joinedAt: sql`coalesce(${clubMembers.joinedAt}, excluded.joined_at)`,
      },
      setWhere: sql`${clubMembers.status} NOT IN ('banned', 'active')
        AND EXISTS (SELECT 1 FROM orders WHERE id = ${order.id} AND status = 'pending')`,
    });
}

export function setSeatStmt(
  db: Db,
  clubId: string,
  userId: string,
  to: "active" | "past_due" | "ended",
  from: string[],
): Stmt {
  return db
    .update(clubMembers)
    .set({ status: to, payBy: null })
    .where(
      and(
        eq(clubMembers.clubId, clubId),
        eq(clubMembers.userId, userId),
        inArray(clubMembers.status, from),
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
    .set({ status: "expired", updatedAt: now })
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

/**
 * What "Stripe says paid" writes for an order still pending: a class's seats are added to its read, the buyer is seated, the order is
 * paid. Each statement checks the order is pending, the order's own last, so a second "paid" for the same order writes nothing.
 */
export function paidStmts(
  db: Db,
  order: Order,
  ids: Partial<
    Pick<
      Order,
      "stripeCheckoutId" | "stripeSubscriptionId" | "stripePaymentIntentId" | "providerRef"
    >
  >,
  now: Date,
): Stmt[] {
  const stmts: Stmt[] = [];
  if (order.kind === "seat" && order.clubId) {
    if (order.priceKind === "group")
      stmts.push(
        db
          .update(clubs)
          .set({ seatsPaid: sql`${clubs.seatsPaid} + ${order.seatCount}` })
          .where(
            and(
              eq(clubs.id, order.clubId),
              sql`EXISTS (SELECT 1 FROM orders WHERE id = ${order.id} AND status = 'pending')`,
            ),
          ),
      );
    else if (order.userId) {
      stmts.push(seatPaidStmt(db, { ...order, clubId: order.clubId, userId: order.userId }, now));
      stmts.push(
        db
          .insert(notifications)
          .values({
            userId: order.userId,
            type: "seat_confirmed",
            title: "Your seat is confirmed",
            data: { readId: order.clubId, orderId: order.id },
            dedupeKey: `seat_confirmed:${order.id}`,
          })
          .onConflictDoNothing(),
      );
    }
  }
  stmts.push(setOrderStmt(db, order.id, { ...ids, status: "paid" }, ["pending"]));
  return stmts;
}

/**
 * The one place the Plus tier is written. Plus is on while any of the reader's Plus orders, from Stripe or a phone store, is paid or
 * still being retried; `status` and `periodEnd` describe the order that just changed.
 */
export function plusTierStmt(db: Db, userId: string, status: string, periodEnd: Date | null): Stmt {
  return db
    .update(profiles)
    .set({
      subscriptionTier: sql`CASE WHEN EXISTS (
        SELECT 1 FROM orders WHERE user_id = ${userId} AND kind = 'plus' AND status IN ('paid', 'past_due')
      ) THEN 'plus' ELSE 'free' END`,
      subscriptionStatus: status,
      subscriptionPeriodEnd: periodEnd,
      updatedAt: new Date(),
    })
    .where(eq(profiles.id, userId));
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

// What the refund rule reads

export type ReadClock = {
  /** The read's chapters, and how many have opened. */
  chapters: number;
  opened: number;
  /** When the newest opened chapter opened. */
  lastOpenedAt: number | null;
};

export async function readClock(db: Db, clubId: string, now: Date): Promise<ReadClock> {
  const [row] = await db
    .select({
      chapters: sql<number>`count(*)`,
      opened: sql<number>`coalesce(sum(case when ${readChapters.opensAt} <= ${now.getTime()} then 1 else 0 end), 0)`,
      lastOpenedAt: sql<
        number | null
      >`max(case when ${readChapters.opensAt} <= ${now.getTime()} then ${readChapters.opensAt} end)`,
    })
    .from(readChapters)
    .where(eq(readChapters.clubId, clubId));
  return row;
}

export async function chaptersFinished(db: Db, userId: string, bookId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(distinct ${readerChapters.chapterId})` })
    .from(readerChapters)
    .where(
      and(
        eq(readerChapters.userId, userId),
        eq(readerChapters.bookId, bookId),
        isNotNull(readerChapters.finishedAt),
      ),
    );
  return row?.n ?? 0;
}
