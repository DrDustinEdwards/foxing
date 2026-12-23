// The payment moves a read's and a seat's own changes set off, for the routes to pass to the reads, seats and account domains.
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { Db } from "../db";
import { clubsRepo, ordersRepo, paymentsRepo } from "../repositories";
import { chapterSpans } from "../repositories/reads";
import type { SeatBilling } from "./club-guards";
import * as clubMoney from "./club-money";
import * as orders from "./orders";
import type { Money } from "./orders";
import { refundFacts, refundable } from "./refund-rule";
import { FINISHES_AFTER_MS, finishedAtMs, readState } from "./reads";
import { each, leaderLeaves } from "./settle";

export function seatBilling(m: Money, isAdmin: (email: string) => boolean): SeatBilling {
  return {
    // Whoever goes, removed or of their own accord, takes their tickets to its coming meetings back with them.
    async refundSeat(readId, userId) {
      await orders.refundTickets(m, readId, userId);
      return orders.refundSeat(m, readId, userId);
    },
    async stopSeatBilling(readId, userId) {
      await orders.refundTickets(m, readId, userId);
      await stopSeatBilling(m, readId, userId);
    },
    closeReadBilling: (readId, why) => orders.closeReadBilling(m, readId, why),
    refundOnCancel: (readId) => refundOnCancel(m.db, readId),
    leaderLeaves: (userId) => leaderLeaves(m, userId),
    refundTicket: (meetingId, userId) => clubMoney.refundTicket(m, meetingId, userId),
    closeMeetingBilling: (meetingId) => clubMoney.closeMeetingBilling(m, meetingId),
    payoutsEnabled: async (userId) => (await paymentsRepo.paysTo(m.db, userId, isAdmin)) !== null,
    async leaderChanged(readId, toUserId) {
      const pays = await paymentsRepo.paysTo(m.db, toUserId, isAdmin);
      // A new leader who cannot be paid yet is still owed their share: the job sends it the day Stripe says their account works.
      await paymentsRepo.setReadTransfer(m.db, readId, pays === "house" ? "none" : "leader");
      // The hand-over is already theirs: a subscription Stripe will not stop now is logged for a person to stop.
      await stopSeatBilling(m, readId, toUserId).catch((err) => {
        logEvent(
          "billing_end_failed",
          { userId: toUserId, readId, error: String(err) },
          { level: "error" },
        );
      });
    },
  };
}

/** A reader left a read of their own accord: a monthly seat stops charging, and nothing is refunded. */
async function stopSeatBilling(m: Money, clubId: string, userId: string): Promise<void> {
  const order = await ordersRepo.getSeatOrder(m.db, clubId, userId);
  if (order?.stripeSubscriptionId)
    await m.client.endSubscription(order.stripeSubscriptionId, "now");
}

/** What canceling the read now would give back to its readers in all: shown to a leader before they cancel or delete their account. */
async function refundOnCancel(db: Db, clubId: string): Promise<number> {
  const now = new Date();
  const live = await ordersRepo.listLiveOrdersForRead(db, clubId);
  const payments = await ordersRepo.listPayments(
    db,
    live.map((o) => o.id),
  );
  const facts = refundFacts(db, now);
  const back = await Promise.all(
    live
      .filter((order) => order.provider === "stripe")
      .map((order) => {
        // Newest first, so the first payment found for an order is its newest.
        const payment = payments.find((p) => p.orderId === order.id) ?? null;
        return refundable(db, order, payment, "canceled", now, facts);
      }),
  );
  return back.reduce((sum, cents) => sum + cents, 0);
}

/**
 * A dated read finishes by itself two weeks after its last chapter opens: it is marked finished on that day and its monthly seats
 * stop charging, as if its leader had finished it. Run with the five-minute job.
 */
export async function finishEndedReads(m: Money, now = new Date()): Promise<number> {
  const reads = await paymentsRepo.listReadsToFinish(
    m.db,
    new Date(now.getTime() - FINISHES_AFTER_MS),
  );
  const spans = await chapterSpans(
    m.db,
    reads.map((r) => r.id),
  );
  const over = reads.filter((r) => readState(r, spans.get(r.id), now.getTime()) === "finished");
  let finished = 0;
  await each(
    "read_finish",
    over,
    (r) => r.id,
    async (read) => {
      await orders.closeReadBilling(m, read.id, "finished");
      await clubsRepo.updateClub(m.db, read.id, {
        finishedAt: new Date(finishedAtMs(read, spans.get(read.id)) ?? now),
      });
      finished += 1;
    },
  );
  return finished;
}
