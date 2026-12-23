// The notices about a reader's own money: a card that failed, money returned, a donation or a gift taken up, a leader's payouts or
// sale in trouble. Each is a statement, so it is written in the batch that records the money itself.
import { sql, type SQL } from "drizzle-orm";
import { DISPUTE_FEE_CENTS } from "../billing/config";
import type { Db } from "../db";
import type { NotificationType } from "../enums";
import { notifications } from "../schema";

type Notice = {
  userId: string | SQL;
  type: NotificationType;
  title: string;
  body: string | SQL;
  data?: Record<string, string>;
  dedupeKey: string;
};

export const noticeStmt = (db: Db, notice: Notice) =>
  db.insert(notifications).values(notice).onConflictDoNothing();

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;
/** The read or club an order was for, by name; one since cleared away has none left to give. */
const clubName = (clubId: string | null, gone = "a read or club") =>
  sql`coalesce((SELECT name FROM clubs WHERE id = ${clubId}), ${gone})`;
const personName = (userId: string | null) =>
  sql`coalesce((SELECT coalesce(display_name, username) FROM profiles WHERE id = ${userId}), 'Someone')`;

/** `cents` null: a phone store gave it back, and Foxing keeps no figure for what the buyer was charged there. */
export function moneyBackNotice(
  db: Db,
  to: { userId: string; clubId: string | null; kind: string; paymentId: string },
  cents: number | null,
  refundedCents: number,
) {
  const amount = cents === null ? "Your payment" : dollars(cents);
  return noticeStmt(db, {
    userId: to.userId,
    type: "money_back",
    title: "Money returned",
    body: sql`${`${amount} for `} || ${clubName(to.clubId, to.kind === "plus" ? "Foxing Plus" : undefined)} || ' has been returned to you.'`,
    data: to.clubId ? { readId: to.clubId } : {},
    dedupeKey: `money_back:${to.paymentId}:${refundedCents}`,
  });
}

/** To the buyer of something that ended early and was paid for in a phone app: only its store can give the money back. */
export function askStoreNotice(
  db: Db,
  order: { id: string; clubId: string | null; provider: string },
  userId: string,
) {
  const store = order.provider === "apple" ? "Apple" : "Google Play";
  return noticeStmt(db, {
    userId,
    type: "money_back",
    title: "You can ask for your money back",
    body: sql`${clubName(order.clubId)} || ${` has ended for you. You paid in the app, so ask ${store} for the refund.`}`,
    data: order.clubId ? { readId: order.clubId } : {},
    dedupeKey: `ask_store:${order.id}`,
  });
}

/** To whoever leads the club: a member gave it money. */
export function givenNotice(
  db: Db,
  order: { id: string; clubId: string; userId: string; amountCents: number },
) {
  const gave = ` gave ${dollars(order.amountCents)} to `;
  return noticeStmt(db, {
    userId: sql`(SELECT creator_id FROM clubs WHERE id = ${order.clubId})`,
    type: "money_received",
    title: "A donation came in",
    body: sql`${personName(order.userId)} || ${gave} || ${clubName(order.clubId)} || '.'`,
    data: { readId: order.clubId },
    dedupeKey: `given:${order.id}`,
  });
}

/** To whoever paid for a gift, once it is taken up. Safe to say again on a retry: its key keeps it to one. */
export async function tellGiver(
  db: Db,
  order: { id: string; clubId: string | null; userId: string | null },
  claimedBy: string,
) {
  if (!order.userId || order.userId === claimedBy) return;
  await noticeStmt(db, {
    userId: order.userId,
    type: "gift_claimed",
    title: "Your gift was taken up",
    body: sql`${personName(claimedBy)} || ' now has the seat you gave in ' || ${clubName(order.clubId)} || '.'`,
    data: order.clubId ? { readId: order.clubId } : {},
    dedupeKey: `gift:${order.id}`,
  });
}

/** A leader's account that could be paid and now cannot. */
export function payoutsPausedNotice(db: Db, userId: string, accountId: string, day: string) {
  return noticeStmt(db, {
    userId,
    type: "payout_problem",
    title: "Your payouts are paused",
    body: "Stripe needs something from you before it can pay you again.",
    data: { page: "payouts" },
    dedupeKey: `payouts_paused:${accountId}:${day}`,
  });
}

/**
 * A bank is taking back a payment a leader has a share in. `leaderId` null: no share has been written yet, so it is whoever
 * leads. `isAccepted`: too small to contest, so it has already gone back.
 */
export function saleDisputedNotice(
  db: Db,
  sale: { leaderId: string | null; clubId: string; disputeId: string; isAccepted: boolean },
) {
  const rest = sale.isAccepted
    ? `. It is too small to contest, so it has gone back. The bank's ${dollars(DISPUTE_FEE_CENTS)} fee and your share come out of what you earn next.`
    : ". Your share of it waits until the bank decides.";
  return noticeStmt(db, {
    userId: sale.leaderId ?? sql`(SELECT creator_id FROM clubs WHERE id = ${sale.clubId})`,
    type: "payout_problem",
    title: "A payment is disputed",
    body: sql`'A bank is disputing a payment for ' || ${clubName(sale.clubId)} || ${rest}`,
    data: { page: "payouts" },
    dedupeKey: `disputed:${sale.disputeId}`,
  });
}
