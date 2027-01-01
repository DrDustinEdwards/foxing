// What an order buys, by its kind, and how it is given and taken away. A seat order seats its buyer; a gift seats whoever claimed it;
// a ticket (a meeting's price, or a share of its cost) says its buyer is going; a finished book is its buyer's for as long as the order
// stands, which the gate asks here; a donation buys nothing. The seat itself is orders.ts.
import { and, eq, inArray, isNotNull, isNull, ne, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { type Db, inList, insertChunks } from "../db";
import { clubMeetingRsvps, clubMembers, clubs, orders, userBooks } from "../schema";
import {
  type Order,
  type Stmt,
  endSeatStmt,
  paidStmts as seatPaidStmts,
  seatOrderOf,
} from "./orders";
import { givenNotice } from "./money-notices";

/** Who sits in the seat an order pays for: its buyer, or for a gift whoever claimed it. */
export const seatOf = (order: Pick<Order, "kind" | "userId" | "forUserId">) =>
  order.kind === "gift" ? order.forUserId : order.userId;

/** The orders under which someone holds, or is just paying for, a finished ebook: `userId`'s own, or anyone's. */
export async function bookOrders(db: Db, bookId: string, userId?: string): Promise<Order[]> {
  return db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.bookId, bookId),
        userId ? eq(orders.userId, userId) : isNotNull(orders.userId),
        inArray(orders.status, ["pending", "paid", "disputed"]),
      ),
    );
}

/** Whether this person bought the finished ebook. It stays theirs until their money goes back. */
export const ownsBook = async (db: Db, bookId: string, userId: string) =>
  (await bookOrders(db, bookId, userId)).some((o) => o.status !== "pending");

/** An order that pays for this person's seat in the read a `club_members` row is for: such a seat is the order's, not the club's. */
const ownSeat = (db: Db, userId: string) =>
  db
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        eq(orders.clubId, clubMembers.clubId),
        seatOrderOf(userId),
        inArray(orders.status, ["paid", "past_due", "disputed"]),
      ),
    );

/**
 * The seats a new member of a club gets in what it is reading: every unfinished read of the club that has no price of its own, a
 * draft included (a club's read seats its members the moment it is made, before it is published; domain/book-clubs.ts). They
 * are written in the batch that seats the person in the club, after that statement; the last one takes them back if the club seat was
 * not given after all (the order had closed, the person was removed, someone else claimed the gift first).
 */
export async function clubReadSeatStmts(
  db: Db,
  clubId: string,
  userId: string,
  now: Date,
): Promise<Stmt[]> {
  const reads = await db
    .select({ id: clubs.id })
    .from(clubs)
    .where(
      and(
        eq(clubs.clubId, clubId),
        isNull(clubs.finishedAt),
        isNull(clubs.cancelledAt),
        isNull(clubs.priceCents),
        ne(clubs.creatorId, userId),
      ),
    );
  if (reads.length === 0) return [];
  const ids = reads.map((read) => read.id);
  const inClub = alias(clubMembers, "in_club");
  const clubSeat = db
    .select({ id: inClub.userId })
    .from(inClub)
    .where(
      and(
        eq(inClub.clubId, clubId),
        eq(inClub.userId, userId),
        inArray(inClub.status, ["active", "past_due"]),
      ),
    );
  return [
    ...insertChunks(ids, (some) =>
      db
        .insert(clubMembers)
        .values(some.map((id) => ({ clubId: id, userId, status: "active", joinedAt: now })))
        .onConflictDoUpdate({
          target: [clubMembers.clubId, clubMembers.userId],
          set: { status: "active", joinedAt: now },
          setWhere: inArray(clubMembers.status, ["left", "ended", "invited"]),
        }),
    ),
    db
      .update(clubMembers)
      .set({ status: "ended", seesMoney: false })
      .where(
        and(
          eq(clubMembers.userId, userId),
          inList(clubMembers.clubId, ids),
          eq(clubMembers.status, "active"),
          notExists(clubSeat),
          notExists(ownSeat(db, userId)),
        ),
      ),
  ];
}

/**
 * "Stripe says paid" for any order: what `paidStmts` writes, and for an order still pending a ticket's "going", a bought book's place
 * in the library and, for a club's dues, a seat in what the club is reading. A renewal, or a payment that finds its order closed, gives neither again.
 */
export async function paidStmts(
  db: Db,
  order: Order,
  ids: Parameters<typeof seatPaidStmts>[2],
  now: Date,
): Promise<Stmt[]> {
  const paid = seatPaidStmts(db, order, ids, now);
  if (order.status !== "pending" || !order.userId) return paid;
  const stmts: Stmt[] = [];
  if (order.kind === "give" && order.clubId)
    stmts.push(givenNotice(db, { ...order, clubId: order.clubId, userId: order.userId }));
  if (order.kind === "seat" && order.clubId)
    stmts.push(...(await clubReadSeatStmts(db, order.clubId, order.userId, now)));
  if (order.kind === "book" && order.bookId)
    stmts.push(
      db
        .insert(userBooks)
        .values({ userId: order.userId, bookId: order.bookId, status: "want" })
        .onConflictDoNothing(),
    );
  if (order.kind === "ticket" && order.meetingId)
    stmts.unshift(
      db
        .insert(clubMeetingRsvps)
        .values({ meetingId: order.meetingId, userId: order.userId, status: "going" })
        .onConflictDoUpdate({
          target: [clubMeetingRsvps.meetingId, clubMeetingRsvps.userId],
          set: { status: "going", updatedAt: now },
          setWhere: sql`EXISTS (SELECT 1 FROM orders WHERE id = ${order.id} AND status = 'pending')`,
        }),
    );
  // The seat first, since the club's reads follow it; the order's own two statements last, since each of these checks it is still pending.
  return [...paid.slice(0, -2), ...stmts, ...paid.slice(-2)];
}

/**
 * Takes back what the order bought, when its money has gone back or its subscription has ended.
 * A seat in a club with dues also carried a seat in each read the club is reading; those end with it, unless the person paid for
 * that read's seat themselves.
 */
export function endStmts(db: Db, order: Order): Stmt[] {
  if (order.kind === "ticket") {
    // A ticket whose order had closed before it was paid said nothing, so its refund unsays nothing.
    if (!order.meetingId || !order.userId || order.status === "expired") return [];
    return [
      db
        .update(clubMeetingRsvps)
        .set({ status: "not_going" })
        .where(
          and(
            eq(clubMeetingRsvps.meetingId, order.meetingId),
            eq(clubMeetingRsvps.userId, order.userId),
          ),
        ),
    ];
  }
  const userId = seatOf(order);
  if ((order.kind !== "seat" && order.kind !== "gift") || !order.clubId || !userId) return [];
  const ended = db
    .select({ id: clubMembers.userId })
    .from(clubMembers)
    .where(
      and(
        eq(clubMembers.clubId, order.clubId),
        eq(clubMembers.userId, userId),
        eq(clubMembers.status, "ended"),
      ),
    );
  const itsReads = db.select({ id: clubs.id }).from(clubs).where(eq(clubs.clubId, order.clubId));
  return [
    endSeatStmt(db, { ...order, userId }),
    db
      .update(clubMembers)
      .set({ status: "ended", payBy: null, seesMoney: false })
      .where(
        and(
          eq(clubMembers.userId, userId),
          inArray(clubMembers.clubId, itsReads),
          inArray(clubMembers.status, ["active", "invited"]),
          ne(clubMembers.role, "owner"),
          sql`EXISTS ${ended}`,
          notExists(ownSeat(db, userId)),
        ),
      ),
  ];
}
