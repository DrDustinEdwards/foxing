// Orders, their payments and leaders' accounts. Stripe is the record of the money and these rows are Foxing's copy, so every change
// here is a conditional write ("paid where pending") that can be replayed, and a webhook's writes go in one batch with its event id.
import { type SQL, and, desc, eq, inArray, isNotNull, lt, ne, notExists, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { chunked, type Db } from "../db";
import {
  billingEvents,
  clubMembers,
  clubs,
  leaderAccounts,
  notifications,
  orderPayments,
  orders,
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

/** Every order of the buyer's that can still take money: an open checkout, or a subscription that may still be charging. */
export async function listChargeableOrders(db: Db, userId: string): Promise<Order[]> {
  return db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.userId, userId),
        eq(orders.provider, "stripe"),
        inArray(orders.status, ["pending", "paid", "past_due", "disputed"]),
      ),
    );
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

/** Whether this payer already has an unpaid invoice for the class. */
export async function hasOpenInvoice(db: Db, clubId: string, payerEmail: string) {
  const rows = await db
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        eq(orders.clubId, clubId),
        eq(orders.status, "pending"),
        isNotNull(orders.invoiceRef),
        eq(sql`lower(${orders.payerEmail})`, payerEmail.toLowerCase()),
      ),
    )
    .limit(1);
  return rows.length > 0;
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
    .where(
      and(
        eq(orders.clubId, clubId),
        inArray(orders.status, ["pending", "paid", "past_due", "disputed"]),
      ),
    );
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

/**
 * A read's money. The leader's share of a payment counts once it is settled; until then it is `unsettledCents`. What was taken back
 * from them for refunds is `takenBackCents`. So gross, less the two fees, the unsettled and the taken back, is always the net.
 */
export async function sumOrdersForRead(db: Db, clubId: string) {
  const ofRead = eq(orders.clubId, clubId);
  const share = sql`(${orderPayments.amountCents} - ${orderPayments.cardFeeCents} - ${orderPayments.feeCents})`;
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
        unsettledCents: sql<number>`coalesce(sum(case when ${orderPayments.settledAt} is null
          then ${share} else 0 end), 0)`,
        takenBackCents: sql<number>`coalesce(sum(case when ${orderPayments.settledAt} is null then 0
          else ${orderPayments.reversedCents} + ${orderPayments.debtCents} end), 0)`,
        netCents: sql<number>`coalesce(sum(case when ${orderPayments.settledAt} is null then 0
          else ${share} - ${orderPayments.reversedCents} - ${orderPayments.debtCents} end), 0)`,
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
  const rows: OrderPayment[] = [];
  for (const chunk of chunked(orderIds)) {
    rows.push(
      ...(await db.select().from(orderPayments).where(inArray(orderPayments.orderId, chunk))),
    );
  }
  return rows.sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime());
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

/** A read has a new leader: its monthly seats' coming payments are shared with them, or stay with Foxing on a house read. */
export async function setReadTransfer(db: Db, clubId: string, transfer: "leader" | "none") {
  await db
    .update(orders)
    .set({ transfer })
    .where(
      and(
        eq(orders.clubId, clubId),
        eq(orders.kind, "seat"),
        eq(orders.priceKind, "monthly"),
        inArray(orders.status, ["pending", "paid", "past_due", "disputed"]),
      ),
    );
}

/** A payment of the order. It belongs to whoever leads the read at this moment, unless the order's money stays with Foxing. */
export function insertPaymentStmt(
  db: Db,
  order: Order,
  values: Omit<typeof orderPayments.$inferInsert, "orderId" | "leaderId">,
): Stmt {
  return db
    .insert(orderPayments)
    .values({
      ...values,
      orderId: order.id,
      leaderId:
        order.transfer === "leader" && order.clubId
          ? sql`(SELECT creator_id FROM clubs WHERE id = ${order.clubId})`
          : null,
    })
    .onConflictDoNothing({ target: orderPayments.stripePaymentIntentId });
}

// Seats

/** The seat states that take one of a read's seats, a seat still being paid for included. */
const TAKES_A_SEAT = sql`('active', 'past_due', 'pending_payment')`;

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
            WHERE club_id = ${seat.clubId} AND user_id != ${seat.userId} AND status IN ${TAKES_A_SEAT})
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
  when?: SQL,
): Stmt {
  return db
    .update(clubMembers)
    .set({ status: to, payBy: null })
    .where(
      and(
        eq(clubMembers.clubId, clubId),
        eq(clubMembers.userId, userId),
        inArray(clubMembers.status, from),
        when,
      ),
    );
}

/**
 * Ends the seat one reader's order paid for (never called for a class's order, whose buyer is the leader). A seat the reader has
 * since bought again with another order is that order's, and stays, while that order is paid for or its dispute is undecided. So
 * does the seat of someone who has since taken the read over: a leader's seat is not one an order pays for.
 */
export function endSeatStmt(db: Db, order: Order): Stmt {
  const [clubId, userId] = [order.clubId ?? "", order.userId ?? ""];
  const again = and(
    eq(orders.clubId, clubId),
    eq(orders.userId, userId),
    eq(orders.kind, "seat"),
    ne(orders.id, order.id),
    inArray(orders.status, ["paid", "past_due", "disputed"]),
  );
  const bought = db.select({ id: orders.id }).from(orders).where(again);
  const stays = and(notExists(bought), ne(clubMembers.role, "owner"));
  return setSeatStmt(db, clubId, userId, "ended", ["active", "past_due"], stays);
}

/**
 * What "Stripe says paid" writes: for an order still pending, a class's seats are added to its read, the buyer is seated and the
 * order is paid. Each statement checks the order is pending, the order's own last, so a second "paid" for the same order writes
 * nothing. An order already closed stays closed and only learns its Stripe ids.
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
      if (order.status === "pending")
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
  stmts.push(
    db
      .update(orders)
      .set({
        ...ids,
        // Someone removed from the read while they were paying, or whose account is gone, gets no seat: the order is closed and
        // its payment goes back. A class's order has no buyer to seat.
        status: sql`CASE WHEN ${order.priceKind} != 'group' AND (${order.userId} IS NULL OR EXISTS (
          SELECT 1 FROM club_members WHERE club_id = ${order.clubId} AND user_id = ${order.userId} AND status = 'banned'
        )) THEN 'expired' ELSE 'paid' END`,
        updatedAt: now,
      })
      .where(and(eq(orders.id, order.id), eq(orders.status, "pending"))),
    // Paid after Foxing had closed it: the ids are kept, so the refund can stop a monthly seat's subscription.
    setOrderStmt(db, order.id, ids, ["expired"]),
  );
  return stmts;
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
