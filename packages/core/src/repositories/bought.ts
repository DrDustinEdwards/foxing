// What an order buys, by its kind, and how it is given and taken away. A seat order seats its buyer; a gift seats whoever claimed it;
// a ticket (a meeting's price, or a share of its cost) says its buyer is going; a donation buys nothing. The seat itself is orders.ts.
import { and, eq, inArray, isNull, ne, notExists, sql } from "drizzle-orm";
import type { Db } from "../db";
import { clubMeetingRsvps, clubMembers, clubs, orders } from "../schema";
import { type Order, type Stmt, endSeatStmt, paidStmts as seatPaidStmts } from "./orders";

/** Who sits in the seat an order pays for: its buyer, or for a gift whoever claimed it. */
export const seatOf = (order: Pick<Order, "kind" | "userId" | "forUserId">) =>
  order.kind === "gift" ? order.forUserId : order.userId;

/** The seats a new member of a club gets in what it is reading: every unfinished read of the club that has no price of its own. */
export async function clubReadSeatStmts(
  db: Db,
  clubId: string,
  userId: string,
  now: Date,
): Promise<Stmt[]> {
  const [reads, [seat]] = await Promise.all([
    db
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
      ),
    db
      .select({ status: clubMembers.status })
      .from(clubMembers)
      .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.userId, userId))),
  ]);
  // Someone removed from the club while they were paying gets no seat, and their money back.
  if (seat?.status === "banned") return [];
  return reads.map((read) =>
    db
      .insert(clubMembers)
      .values({ clubId: read.id, userId, status: "active", joinedAt: now })
      .onConflictDoUpdate({
        target: [clubMembers.clubId, clubMembers.userId],
        set: { status: "active", joinedAt: now },
        setWhere: inArray(clubMembers.status, ["left", "ended", "invited"]),
      }),
  );
}

/**
 * "Stripe says paid" for any order: what `paidStmts` writes, for a ticket the buyer's "going", and for a club's dues a seat in
 * what the club is reading. Safe to run twice, as it is.
 */
export async function paidStmts(
  db: Db,
  order: Order,
  ids: Parameters<typeof seatPaidStmts>[2],
  now: Date,
): Promise<Stmt[]> {
  const stmts: Stmt[] = [];
  if (order.kind === "seat" && order.priceKind !== "group" && order.clubId && order.userId)
    stmts.push(...(await clubReadSeatStmts(db, order.clubId, order.userId, now)));
  if (order.kind === "ticket" && order.meetingId && order.userId)
    stmts.push(
      db
        .insert(clubMeetingRsvps)
        .values({ meetingId: order.meetingId, userId: order.userId, status: "going" })
        .onConflictDoUpdate({
          target: [clubMeetingRsvps.meetingId, clubMeetingRsvps.userId],
          set: { status: "going", updatedAt: now },
          setWhere: sql`EXISTS (SELECT 1 FROM orders WHERE id = ${order.id} AND status = 'pending')`,
        }),
    );
  return [...stmts, ...seatPaidStmts(db, order, ids, now)];
}

/**
 * Takes back what the order bought, when its money has gone back or its subscription has ended. Never called for a class's order.
 * A seat in a club with dues also carried a seat in each read the club is reading; those end with it, unless the person paid for
 * that read's seat themselves.
 */
export function endStmts(db: Db, order: Order): Stmt[] {
  if (order.kind === "ticket") {
    if (!order.meetingId || !order.userId) return [];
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
  const ownSeat = db
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        eq(orders.clubId, clubMembers.clubId),
        eq(orders.userId, userId),
        eq(orders.kind, "seat"),
        inArray(orders.status, ["paid", "past_due", "disputed"]),
      ),
    );
  const itsReads = db.select({ id: clubs.id }).from(clubs).where(eq(clubs.clubId, order.clubId));
  return [
    endSeatStmt(db, { ...order, userId }),
    db
      .update(clubMembers)
      .set({ status: "ended", payBy: null })
      .where(
        and(
          eq(clubMembers.userId, userId),
          inArray(clubMembers.clubId, itsReads),
          inArray(clubMembers.status, ["active", "invited"]),
          ne(clubMembers.role, "owner"),
          sql`EXISTS ${ended}`,
          notExists(ownSeat),
        ),
      ),
  ];
}
