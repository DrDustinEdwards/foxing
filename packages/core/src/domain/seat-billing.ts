// The payment moves a read's and a seat's own changes set off, for the routes to pass to the reads, seats and account domains.
import type { Db } from "../db";
import { ordersRepo, paymentsRepo } from "../repositories";
import type { SeatBilling } from "./club-guards";
import * as orders from "./orders";
import type { Money } from "./orders";
import { leaderLeaves } from "./settle";

export function seatBilling(m: Money, isAdmin: (email: string) => boolean): SeatBilling {
  return {
    refundSeat: (readId, userId) => orders.refundSeat(m, readId, userId),
    stopSeatBilling: (readId, userId) => orders.stopSeatBilling(m, readId, userId),
    closeReadBilling: (readId, why) => orders.closeReadBilling(m, readId, why),
    refundOnCancel: (readId) => refundOnCancel(m.db, readId),
    leaderLeaves: (userId) => leaderLeaves(m, userId),
    payoutsEnabled: async (userId) => (await paymentsRepo.paysTo(m.db, userId, isAdmin)) !== null,
  };
}

/** What canceling the read now would give back to its readers in all: shown to a leader before they cancel or delete their account. */
async function refundOnCancel(db: Db, clubId: string): Promise<number> {
  const live = await ordersRepo.listLiveOrdersForRead(db, clubId);
  const seen = await orders.orderViews(db, live, "canceled");
  return seen.reduce((sum, order) => sum + order.refundableCents, 0);
}
