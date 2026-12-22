import { SELF_PACED_REFUND_MS } from "../billing";
import type { Db } from "../db";
import { clubsRepo, ordersRepo } from "../repositories";
import type { Order, OrderPayment, ReadClock } from "../repositories/orders";

// The refund rule (plan, design check finding 9)

export type RefundAsk = "buyer" | "leader" | "removed" | "canceled";

/**
 * What a refund asked for now returns. The leader may give back all of it at any time. Otherwise: a read with dated chapters is refunded
 * in full until its second chapter opens, and after that only its unopened share when the leader cancels it or removes the reader; a
 * self-paced read in full for seven days to someone who has finished no more than one chapter; a monthly seat for the month just paid,
 * if no chapter has opened in it. A class's seats were paid for together and are given back together, only when its read is canceled.
 */
export function refundableCents(a: {
  by: RefundAsk;
  order: Pick<Order, "kind" | "priceKind" | "status">;
  /** The order's newest payment. */
  payment: Pick<OrderPayment, "amountCents" | "refundedCents" | "paidAt"> | null;
  selfPaced: boolean;
  clock: ReadClock;
  finished: number;
  now: number;
}): number {
  if (a.order.kind !== "seat" || !a.payment) return 0;
  if (a.order.status !== "paid" && a.order.status !== "past_due") return 0;
  if (a.order.priceKind === "group" && a.by !== "canceled") return 0;
  const left = a.payment.amountCents - a.payment.refundedCents;
  const paidAt = a.payment.paidAt.getTime();
  if (a.by === "leader") return left;
  if (a.order.priceKind === "monthly") return (a.clock.lastOpenedAt ?? 0) < paidAt ? left : 0;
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

export async function refundable(
  db: Db,
  order: Order,
  payment: OrderPayment | null,
  by: RefundAsk,
  now: Date,
  /** The order's read and its clock, when the caller asks about many orders of one read. */
  known?: { club: clubsRepo.Club; clock: ReadClock },
): Promise<number> {
  if (!order.clubId || !payment) return 0;
  const club = known?.club ?? (await clubsRepo.getClubById(db, order.clubId));
  if (!club) return 0;
  const finished =
    club.selfPaced && order.userId && club.currentBookId && order.priceKind !== "group"
      ? await ordersRepo.chaptersFinished(db, order.userId, club.currentBookId)
      : 0;
  return refundableCents({
    by,
    order,
    payment,
    selfPaced: club.selfPaced,
    clock: known?.clock ?? (await ordersRepo.readClock(db, order.clubId, now)),
    finished,
    now: now.getTime(),
  });
}
