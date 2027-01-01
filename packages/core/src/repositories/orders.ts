// Orders, their payments and leaders' accounts. Stripe is the record of the money and these rows are Foxing's copy, so every change
// here is a conditional write ("paid where pending") that can be replayed, and a webhook's writes go in one batch with its event id.
import { type SQL, and, desc, eq, inArray, isNotNull, ne, notExists, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { nanoid } from "nanoid";
import { PAST_DUE_DAYS, periodDays } from "../billing/config";
import { chunked, type Db } from "../db";
import { takesSeat } from "./clubs";
import { DAY_MS } from "../time";
import {
  bookChapters,
  books,
  billingEvents,
  clubMembers,
  clubs,
  leaderAccounts,
  orderPayments,
  leftBilling,
  orders,
  readChapters,
  notifications,
} from "../schema";

export type Order = typeof orders.$inferSelect;
export type OrderPayment = typeof orderPayments.$inferSelect;
export type LeaderAccountRow = typeof leaderAccounts.$inferSelect;
export type Stmt = BatchItem<"sqlite">;

/** The order status of a subscription that has ended, spelled as the stored rows and the contract spell it. */
export const CANCELED = "cancelled"; // codespell:ignore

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

export async function getOrderByProviderRef(db: Db, provider: string, ref: string) {
  const [row] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.provider, provider), eq(orders.providerRef, ref)))
    .limit(1);
  return row ?? null;
}

/** A subscription's Stripe status as an order's. One Stripe has stopped retrying (`unpaid`) can still be paid, so it is past due. */
export function statusOf(status: string): "paid" | "past_due" | typeof CANCELED | "pending" {
  if (status === "active" || status === "trialing") return "paid";
  if (status === "past_due" || status === "unpaid") return "past_due";
  if (status === "incomplete") return "pending";
  return CANCELED;
}

export async function listOrdersForUser(db: Db, userId: string): Promise<Order[]> {
  return (
    db
      .select()
      .from(orders)
      // An expired one a store took money for is listed too: its buyer is told there to ask the store for it back.
      .where(
        and(
          eq(orders.userId, userId),
          sql`(${orders.status} NOT IN ('pending', 'expired')
          OR (${orders.status} = 'expired' AND ${orders.provider} != 'stripe' AND ${orders.providerRef} IS NOT NULL))`,
        ),
      )
      .orderBy(desc(orders.createdAt))
  );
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

/** A subscription or customer Stripe would not end as its owner left (schema/billing.ts leftBilling). */
export const leaveToEnd = (db: Db, stripeId: string, now = new Date()) =>
  db.insert(leftBilling).values({ stripeId, leftAt: now }).onConflictDoNothing();
/** The longest untried first; a row tried goes to the back, so 50 that Stripe keeps refusing never hold up the rest. */
export async function listLeftToEnd(db: Db, now = new Date()) {
  const rows = await db.select().from(leftBilling).orderBy(leftBilling.leftAt).limit(50);
  const ids = rows.map((row) => row.stripeId);
  if (ids.length > 0)
    await db.update(leftBilling).set({ leftAt: now }).where(inArray(leftBilling.stripeId, ids));
  return rows;
}
export const endedAtStripe = (db: Db, stripeId: string) =>
  db.delete(leftBilling).where(eq(leftBilling.stripeId, stripeId));

/** A person's tickets and shares for a club's or read's meetings, paid or with a checkout still open. */
export async function listTickets(db: Db, clubId: string, userId: string): Promise<Order[]> {
  return db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.clubId, clubId),
        eq(orders.userId, userId),
        eq(orders.kind, "ticket"),
        inArray(orders.status, ["pending", "paid", "past_due", "disputed"]),
      ),
    );
}

/** The buyer's newest open checkout for one thing: a finished ebook, Plus, or in a read its seat, a gift or a donation. */
export async function getPendingOrder(
  db: Db,
  userId: string,
  { bookId, clubId, kind }: Pick<typeof orders.$inferInsert, "bookId" | "clubId" | "kind">,
) {
  const [row] = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.userId, userId),
        eq(orders.status, "pending"),
        eq(orders.kind, kind),
        bookId ? eq(orders.bookId, bookId) : clubId ? eq(orders.clubId, clubId) : undefined,
      ),
    )
    .orderBy(desc(orders.createdAt))
    .limit(1);
  return row ?? null;
}

/** The orders that can give this person a seat: their own, or a gift they claimed. */
export const seatOrderOf = (userId: string) =>
  or(
    and(eq(orders.userId, userId), eq(orders.kind, "seat")),
    and(eq(orders.forUserId, userId), eq(orders.kind, "gift")),
  );

/** A person's order that still gives a seat in the read: the one Stripe charges again first, then the newest. */
export async function getSeatOrder(db: Db, clubId: string, userId: string): Promise<Order | null> {
  const [row] = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.clubId, clubId),
        seatOrderOf(userId),
        inArray(orders.status, ["paid", "past_due", "disputed"]),
      ),
    )
    .orderBy(sql`${orders.stripeSubscriptionId} IS NULL`, desc(orders.createdAt))
    .limit(1);
  return row ?? null;
}

/** The orders ending a read has to close. A finish leaves alone what was bought after it: a self-paced read goes on selling. */
export async function listLiveOrdersForRead(
  db: Db,
  clubId: string,
  why?: string,
): Promise<Order[]> {
  return db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.clubId, clubId),
        inArray(orders.status, ["pending", "paid", "past_due", "disputed"]),
        why === "finished"
          ? sql`not exists (select 1 from ${clubs} where ${clubs.id} = ${orders.clubId} and ${clubs.finishedAt} < ${orders.createdAt})`
          : undefined,
      ),
    );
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
    .set({ updatedAt: new Date(), ...values })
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

/** When a failing subscription's time is up: PAST_DUE_DAYS into the period its failed charge was for. */
export function graceOver(periodEnd: Date | null, priceKind: string | null, now: Date) {
  return (
    !!periodEnd &&
    periodEnd.getTime() + (PAST_DUE_DAYS - periodDays(priceKind)) * DAY_MS <= now.getTime()
  );
}

/**
 * Subscriptions whose card is failing and that may be due to end: their time is up as last heard, or no payment of theirs is
 * written down. `paid` says which; Stripe is asked before anything ends.
 */
export async function listOverdue(db: Db, now: Date) {
  const rows = await db
    .select({
      order: orders,
      // Spelled out: inside the subquery a bare `id` would be the payment's own.
      paid: sql<number>`EXISTS (SELECT 1 FROM order_payments WHERE order_id = orders.id)`,
    })
    .from(orders)
    .where(and(eq(orders.status, "past_due"), isNotNull(orders.stripeSubscriptionId)))
    .orderBy(orders.updatedAt);
  return rows
    .map(({ order, paid }) => ({ order, paid: !!paid }))
    .filter(({ order, paid }) => !paid || graceOver(order.periodEnd, order.priceKind, now))
    .slice(0, 200);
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

/**
 * A payment of the order. It belongs to whoever leads the read at this moment, unless the order's money stays with Foxing: both are
 * read as the row is written, so a hand-over between reading `order` and here cannot pair the new leader with the old terms.
 */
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
          ? sql`(SELECT c.creator_id FROM clubs c JOIN orders o ON o.club_id = c.id WHERE o.id = ${order.id} AND o.transfer = 'leader')`
          : null,
    })
    .onConflictDoNothing({ target: orderPayments.stripePaymentIntentId });
}

// Seats

/** A club has room for this person: no limit, or fewer other people seated or holding a place than it allows. */
const roomFor = (clubId: string, userId: string, now: Date) => sql`(
  (SELECT max_members FROM clubs WHERE id = ${clubId}) IS NULL
  OR (SELECT count(*) FROM club_members
       WHERE club_id = ${clubId} AND user_id != ${userId} AND ${takesSeat(clubMembers, now)})
     < (SELECT max_members FROM clubs WHERE id = ${clubId}))`;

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
    WHERE ${roomFor(seat.clubId, seat.userId, new Date())}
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

/**
 * Gives the buyer of a still-pending order their seat. A removed person stays removed, and so does one whose held place lapsed and
 * was taken before the payment was heard of: the row holdSeat left is never seated past the limit, and the money goes back
 * (unseated refund).
 */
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
        AND EXISTS (SELECT 1 FROM orders WHERE id = ${order.id} AND status = 'pending')
        AND ${roomFor(order.clubId, order.userId, now)}`,
    });
}

export function setSeatStmt(
  db: Db,
  clubId: string,
  userId: string,
  to: "active" | "past_due" | "ended" | "invited",
  from: string[],
  when?: SQL,
): Stmt {
  return (
    db
      .update(clubMembers)
      // An ended seat gives up the leader's leave to see the money, as one left or banned does: coming back is not that leave.
      .set({ status: to, payBy: null, ...(to === "ended" && { seesMoney: false }) })
      .where(
        and(
          eq(clubMembers.clubId, clubId),
          eq(clubMembers.userId, userId),
          inArray(clubMembers.status, from),
          when,
        ),
      )
  );
}

/**
 * Ends the seat one reader's order paid for. A seat the reader has since bought again with another order, or been given, is that
 * order's, and stays, while that order is paid for or its dispute is undecided. So does the seat of someone who has since taken the
 * read over: a leader's seat is not one an order pays for.
 */
export function endSeatStmt(db: Db, order: Order): Stmt {
  const [clubId, userId] = [order.clubId ?? "", order.userId ?? ""];
  const again = and(
    eq(orders.clubId, clubId),
    seatOrderOf(userId),
    ne(orders.id, order.id),
    inArray(orders.status, ["paid", "past_due", "disputed"]),
  );
  const bought = db.select({ id: orders.id }).from(orders).where(again);
  const stays = and(notExists(bought), ne(clubMembers.role, "owner"));
  return setSeatStmt(db, clubId, userId, "ended", ["active", "past_due"], stays);
}

/**
 * What "Stripe says paid" writes: for an order still pending, the buyer is seated and the order is paid. Each statement checks the
 * order is pending, the order's own last, so a second "paid" for the same order writes nothing. An order already closed stays
 * closed and only learns its Stripe ids.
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
  if (order.kind === "seat" && order.clubId && order.userId) {
    stmts.push(seatPaidStmt(db, { ...order, clubId: order.clubId, userId: order.userId }, now));
    if (order.status === "pending")
      // Only someone the statement above seated: a buyer removed while they paid gets their money back instead.
      stmts.push(
        db
          .insert(notifications)
          .select(sql`SELECT ${nanoid()}, user_id, 'seat_confirmed', 'Your seat is confirmed', NULL,
            ${JSON.stringify({ readId: order.clubId, orderId: order.id })}, 0, NULL, NULL, NULL, ${`seat_confirmed:${order.id}`}, ${now.getTime()}
            FROM club_members WHERE club_id = ${order.clubId} AND user_id = ${order.userId} AND status = 'active'`)
          .onConflictDoNothing(),
      );
  }
  stmts.push(
    db
      .update(orders)
      .set({
        ...ids,
        // Someone removed from the read while they were paying, or whose account is gone, gets no seat: the order is closed and
        // its payment goes back.
        status: sql`CASE WHEN ${order.userId} IS NULL OR EXISTS (
          SELECT 1 FROM club_members WHERE club_id = ${order.clubId} AND user_id = ${order.userId} AND status = 'banned'
        ) OR (${order.kind} = 'book' AND (NOT EXISTS (
          SELECT 1 FROM books WHERE id = ${order.bookId} AND free_chapters IS NOT NULL AND price_cents IS NOT NULL AND withdrawn_at IS NULL
        ) OR EXISTS (
          SELECT 1 FROM orders o WHERE o.kind = 'book' AND o.book_id = ${order.bookId} AND o.user_id = ${order.userId}
            AND o.id != ${order.id} AND o.status IN ('paid', 'disputed')
        ))) THEN 'expired' ELSE 'paid' END`,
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

/**
 * A chapter opened on its date, or when it was ready if that came later; one still a draft has not opened, and neither has one on a
 * writer's page whose book is off the page (domain/writer-page.ts `isOnPage`). None opens once the read is finished.
 */
export async function readClock(db: Db, clubId: string, now: Date): Promise<ReadClock> {
  const onPage = sql`(${clubs.isWriter} = 0 or (${books.freeChapters} is not null and ${books.withdrawnAt} is null))`;
  const until = sql`min(${now.getTime()}, coalesce(${clubs.finishedAt}, ${now.getTime()}))`;
  const openedAt = sql`case when ${bookChapters.status} = 'ready' and ${onPage} then max(${readChapters.opensAt}, coalesce(${bookChapters.readyAt}, 0)) end`;
  const [row] = await db
    .select({
      chapters: sql<number>`count(*)`,
      opened: sql<number>`coalesce(sum(case when ${openedAt} <= ${until} then 1 else 0 end), 0)`,
      lastOpenedAt: sql<number | null>`max(case when ${openedAt} <= ${until} then ${openedAt} end)`,
    })
    .from(readChapters)
    .innerJoin(bookChapters, eq(bookChapters.id, readChapters.chapterId))
    .innerJoin(books, eq(books.id, bookChapters.bookId))
    .innerJoin(clubs, eq(clubs.id, readChapters.clubId))
    .where(eq(readChapters.clubId, clubId));
  return row;
}
