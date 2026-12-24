import { FINISH_REFUND_MS, SELF_PACED_REFUND_MS, periodDays, recurs } from "../billing";
import { DAY_MS } from "../time";
import { eq } from "drizzle-orm";
import type { Db } from "../db";
import { boughtRepo, clubsRepo, ordersRepo } from "../repositories";
import type { Order, OrderPayment, ReadClock } from "../repositories/orders";
import { chaptersFinished } from "../repositories/reads";
import { books } from "../schema";

/** Who asks: the buyer, the leader giving one back, or the leader's side removing a reader, canceling the read or finishing it. */
export type RefundAsk = "buyer" | "leader" | "removed" | "canceled" | "finished";

/**
 * The refund rule: what a refund asked for now returns. The leader who was paid may give back all of it at any time, except of a
 * class's order or one a bank is disputing. Otherwise: a read with dated chapters is refunded in full until its second chapter
 * opens, and after that only its unopened share when the leader cancels it or removes the reader; a self-paced read, whose chapters
 * are all open from the start, to its buyer in full for seven days from each payment if they have finished no more than one chapter,
 * and when the leader cancels it or removes the reader, in full to a reader who finished no more than one and otherwise the share
 * they had not finished, however long ago they paid, and by the month as dues are. A leader who finishes a self-paced read owes the
 * same to whoever paid in the 30 days before, and finishing any other read owes nothing. A monthly seat in a dated read: the month
 * just paid, if no chapter has opened in it, and a writer's membership the same way. A class's seats were paid for together and are
 * given back together, only when its read is canceled.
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
  /** This read's chapters its reader has finished since that payment. */
  finished: number;
  now: number;
  /** When the leader finished the read, for `finished`: now, until it is written down. */
  endedAt?: number;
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
  if (a.by === "finished") {
    const seat = a.order.kind === "seat" || (a.order.kind === "gift" && !!a.order.forUserId);
    const before = (a.endedAt ?? a.now) - paidAt;
    if (!seat || !a.selfPaced || a.membership || before < 0 || before > FINISH_REFUND_MS) return 0;
  }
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
      Math.ceil((paid * Math.min(days, Math.max(0, Math.floor((end - a.now) / DAY_MS)))) / days) -
        back,
    );
  const { amountCents, refundedCents } = a.payment;
  const end = a.order.periodEnd?.getTime();
  const days = periodDays(a.order.priceKind);
  const ownPace = a.selfPaced && !a.membership;
  if (a.dues || (ownPace && a.by !== "buyer" && recurs(a.order.priceKind))) {
    const start = a.order.kind === "gift" && end ? end - days * DAY_MS : paidAt;
    if (a.now - start <= SELF_PACED_REFUND_MS) return left;
    if (a.by === "buyer" || !end) return 0;
    return unusedCents(end, days, amountCents, refundedCents);
  }
  // What is left of the price for the chapters not had, rounded up for the reader, less what has already gone back.
  const { chapters, opened } = a.clock;
  const share = (had: number) =>
    Math.max(0, Math.ceil((amountCents * (chapters - had)) / chapters) - refundedCents);
  if (ownPace) {
    if (a.by === "buyer")
      return a.now - paidAt <= SELF_PACED_REFUND_MS && a.finished <= 1 ? left : 0;
    return a.finished <= 1 ? left : share(a.finished);
  }
  if (recurs(a.order.priceKind)) {
    if ((a.clock.lastOpenedAt ?? 0) < paidAt) return left;
    // A membership the writer's side ends early gives back the days not had.
    if (!a.membership || a.by === "buyer" || !end) return 0;
    return unusedCents(end, days, amountCents, refundedCents);
  }
  if (opened < 2) return left;
  return a.by === "buyer" ? 0 : share(opened);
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

/** What a refund rests on besides its order and payment, each read once however many orders are asked about. */
export function refundFacts(db: Db, now: Date) {
  const once = <T>(load: (id: string) => Promise<T>) => {
    const seen = new Map<string, Promise<T>>();
    return (id: string) => {
      const found = seen.get(id) ?? load(id);
      seen.set(id, found);
      return found;
    };
  };
  return {
    club: once((id) => clubsRepo.getClubById(db, id)),
    clock: once((id) => ordersRepo.readClock(db, id, now)),
    meeting: once((id) => clubsRepo.getMeetingById(db, id)),
  };
}

export async function refundable(
  db: Db,
  order: Order,
  payment: OrderPayment | null,
  by: RefundAsk,
  now: Date,
  facts = refundFacts(db, now),
): Promise<number> {
  if (!payment) return 0;
  if (order.kind === "book") return bookRefundable(db, order, payment, by, now);
  if (!order.clubId) return 0;
  const club = await facts.club(order.clubId);
  if (!club) return 0;
  // A read handed over since: the leader who was paid bears the refund, so the new one cannot give it.
  const paidTo = payment.leaderId ?? payment.leaderAccount;
  if (by === "leader" && paidTo && paidTo !== club.creatorId) return 0;
  const reader = boughtRepo.seatOf(order);
  const clock = await facts.clock(order.clubId);
  const counts = club.selfPaced && club.currentBookId && order.priceKind !== "group";
  let finished = 0;
  if (counts && reader)
    finished = await chaptersFinished(db, reader, club.currentBookId ?? "", {
      readId: club.id,
      since: payment.paidAt,
    });
  // Their account is gone, and their reading with it: what was counted then, or all of it where nothing was.
  else if (counts && order.kind === "seat") finished = order.chaptersFinished ?? Infinity;
  const meeting = order.meetingId ? await facts.meeting(order.meetingId) : null;
  return refundableCents({
    by,
    order,
    payment,
    selfPaced: club.selfPaced,
    clock,
    finished,
    now: now.getTime(),
    endedAt: club.finishedAt?.getTime(),
    dues: !club.currentBookId && !club.clubId && !club.isWriter,
    membership: club.isWriter,
    meetingAt: meeting?.isCancelled ? Infinity : (meeting?.meetingDate.getTime() ?? null),
  });
}
