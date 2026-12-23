import { SELF_PACED_REFUND_MS, periodDays, recurs } from "../billing";
import { eq } from "drizzle-orm";
import type { Db } from "../db";
import { boughtRepo, clubsRepo, ordersRepo } from "../repositories";
import type { Order, OrderPayment, ReadClock } from "../repositories/orders";
import { chaptersFinished } from "../repositories/reads";
import { books } from "../schema";

// The refund rule (plan, design check finding 9)

const DAY = 24 * 60 * 60_000;

export type RefundAsk = "buyer" | "leader" | "removed" | "canceled";

/**
 * What a refund asked for now returns. The leader may give back all of it at any time. Otherwise: a read with dated chapters is refunded
 * in full until its second chapter opens, and after that only its unopened share when the leader cancels it or removes the reader; a
 * self-paced read in full for seven days to someone who has finished no more than one chapter; a monthly seat for the month just paid,
 * if no chapter has opened in it, and a writer's membership the same way. A class's seats were paid for together and are given back together, only when its read is canceled.
 * A club's dues: in full for seven days, and after that the unused part of the month or year when the leader removes the member or
 * closes the club, counted in whole days so that asking twice in a day asks for the same amount. A ticket or a share of a meeting's
 * cost: in full until the meeting begins, and whenever it is called off. A gift nobody has claimed: in full; a claimed one is its
 * reader's seat, which its buyer cannot take back, and its month or year began when it was claimed. A donation: only when the leader
 * gives it back. A month or year past due: nothing, except by the leader's own refund. A finished ebook: as a self-paced read,
 * and at any time once Foxing has taken the book down.
 */
export function refundableCents(a: {
  by: RefundAsk;
  order: Pick<Order, "kind" | "priceKind" | "status"> &
    Partial<Pick<Order, "forUserId" | "periodEnd">>;
  /** The order's newest payment. */
  payment: Pick<OrderPayment, "amountCents" | "refundedCents" | "paidAt"> | null;
  selfPaced: boolean;
  clock: ReadClock;
  finished: number;
  now: number;
  /** The order is for a club's dues, not a read: a club has no chapters to count. */
  dues?: boolean;
  /** The book an order bought, taken down by Foxing: its buyer can no longer open it. */
  bookClosed?: boolean;
  /** The order is a membership of a writer's page. */
  membership?: boolean;
  /** When the meeting a ticket is for begins: never, once it is called off. Null when the meeting is gone. */
  meetingAt?: number | null;
}): number {
  if (a.order.kind === "plus" || !a.payment) return 0;
  if (a.order.status !== "paid" && a.order.status !== "past_due") return 0;
  if (a.order.priceKind === "group" && a.by !== "canceled") return 0;
  const left = a.payment.amountCents - a.payment.refundedCents;
  const paidAt = a.payment.paidAt.getTime();
  if (a.by === "leader") return left;
  if (a.order.kind === "give") return 0;
  if (a.order.kind === "book" && a.by !== "buyer") return 0;
  if (a.bookClosed) return left;
  if (a.order.kind === "ticket") return a.meetingAt && a.now < a.meetingAt ? left : 0;
  if (a.order.kind === "gift" && (!a.order.forUserId || a.by === "buyer"))
    return a.order.forUserId ? 0 : left;
  // The newest payment of a month or year now past due bought the one before it, which has been had.
  if (a.order.status === "past_due" && recurs(a.order.priceKind)) return 0;
  // What is left of a paid month or year, counted in whole days, less what has already gone back.
  const unusedCents = (end: number, days: number, paid: number, back: number) =>
    Math.max(
      0,
      Math.ceil((paid * Math.min(days, Math.max(0, Math.floor((end - a.now) / DAY)))) / days) -
        back,
    );
  const { amountCents, refundedCents } = a.payment;
  const end = a.order.periodEnd?.getTime();
  const days = periodDays(a.order.priceKind);
  if (a.dues) {
    const start = a.order.kind === "gift" && end ? end - days * DAY : paidAt;
    if (a.now - start <= SELF_PACED_REFUND_MS) return left;
    if (a.by === "buyer" || !end) return 0;
    return unusedCents(end, days, amountCents, refundedCents);
  }
  if (recurs(a.order.priceKind)) {
    if ((a.clock.lastOpenedAt ?? 0) < paidAt) return left;
    // A membership the writer's side ends early gives back the days not had.
    if (!a.membership || a.by === "buyer" || !end) return 0;
    return unusedCents(end, days, amountCents, refundedCents);
  }
  if (a.selfPaced) return a.now - paidAt <= SELF_PACED_REFUND_MS && a.finished <= 1 ? left : 0;
  if (a.clock.opened < 2) return left;
  if (a.by === "buyer") return 0;
  const unopened = a.clock.chapters - a.clock.opened;
  const share =
    a.clock.chapters === 0
      ? a.payment.amountCents
      : Math.ceil((a.payment.amountCents * unopened) / a.clock.chapters);
  return Math.max(0, share - a.payment.refundedCents);
}

/** A finished ebook is refunded as a read at the reader's own pace is, whether or not its writer's page is still there. */
async function bookRefundable(
  db: Db,
  order: Order,
  payment: OrderPayment,
  by: RefundAsk,
  now: Date,
): Promise<number> {
  const { bookId, userId } = order;
  const [book] = bookId
    ? await db.select({ by: books.withdrawnBy }).from(books).where(eq(books.id, bookId))
    : [];
  return refundableCents({
    by,
    order,
    payment,
    selfPaced: true,
    clock: { chapters: 0, opened: 0, lastOpenedAt: null },
    finished: bookId && userId ? await chaptersFinished(db, userId, bookId) : 0,
    now: now.getTime(),
    bookClosed: book?.by === "admin",
  });
}

export async function refundable(
  db: Db,
  order: Order,
  payment: OrderPayment | null,
  by: RefundAsk,
  now: Date,
  /** The order's read and its clock, when the caller asks about many orders of one read. */
  known?: { club: clubsRepo.Club; clock: ReadClock },
): Promise<number> {
  if (!payment) return 0;
  if (order.kind === "book") return bookRefundable(db, order, payment, by, now);
  if (!order.clubId) return 0;
  const club = known?.club ?? (await clubsRepo.getClubById(db, order.clubId));
  if (!club) return 0;
  const reader = boughtRepo.seatOf(order);
  const finished =
    club.selfPaced && reader && club.currentBookId && order.priceKind !== "group"
      ? await chaptersFinished(db, reader, club.currentBookId)
      : 0;
  const meeting = order.meetingId ? await clubsRepo.getMeetingById(db, order.meetingId) : null;
  return refundableCents({
    by,
    order,
    payment,
    selfPaced: club.selfPaced,
    clock: known?.clock ?? (await ordersRepo.readClock(db, order.clubId, now)),
    finished,
    now: now.getTime(),
    dues: !club.currentBookId && !club.clubId && !club.isWriter,
    membership: club.isWriter,
    meetingAt: meeting?.isCancelled ? Infinity : (meeting?.meetingDate.getTime() ?? null),
  });
}
