// What a read's and a seat's own moves do to its money: the price a leader may set, the order on a reader's seat, and the refunds a
// removal, a cancel and a leader's deleted account set off.
import type * as W from "@foxing/types";
import { schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  type Fake,
  adult,
  buySeat,
  db,
  fakeStripe,
  json,
  leaderOf,
  orderOf,
  paymentsOf,
  post,
  seatOf,
  seedChapters,
  seedRead,
  sweep,
} from "./money";
import { callApi } from "./test-api";

const call = (f: Fake, method: string, path: string, user: string, body?: unknown) =>
  callApi(f.api, path, { method, user, body });

/** The leader's own seat, which the read's own routes ask for. */
const seatLeader = (readId: string, userId = "leader") =>
  db()
    .insert(schema.clubMembers)
    .values({ clubId: readId, userId, role: "owner", status: "active", joinedAt: new Date() });

describe("a read's money", () => {
  it("takes a price only from a leader who can be paid, or from Foxing itself", async () => {
    const f = fakeStripe();
    await seedRead("r1", { priceCents: null, priceKind: null });
    await seedChapters("r1", 1, 2);
    await db().update(schema.clubs).set({ currentBookId: "book_r1" });
    const price = { price: { cents: 900, currency: "usd", kind: "once" } };
    await db().update(schema.leaderAccounts).set({ status: "incomplete" });
    const refused = await call(f, "PATCH", "/reads/r1", "leader", price);
    expect(refused.status).toBe(409);
    expect(await json<{ code: string }>(refused)).toMatchObject({ code: "payouts_required" });

    await db().update(schema.leaderAccounts).set({ status: "enabled" });
    expect((await call(f, "PATCH", "/reads/r1", "leader", price)).status).toBe(200);

    // admin@example.com is one of Foxing's administrators: a house read needs no Stripe account.
    await adult("admin");
    await seedRead("r2", { priceCents: null, priceKind: null, currentBookId: "book_r1" }, "admin");
    await db().insert(schema.readChapters).values({
      clubId: "r2",
      chapterId: "r1_ch0",
      position: 0,
      opensAt: new Date(),
    });
    expect(await leaderOf("admin")).toBeUndefined();
    expect((await call(f, "PATCH", "/reads/r2", "admin", price)).status).toBe(200);
  });

  it("shows a reader the order on their seat and what leaving now would give back", async () => {
    const f = fakeStripe();
    await seedRead("r1");
    await seedChapters("r1", 1, 3);
    const orderId = await buySeat(f, "r1", "reader");
    const seen = await json<{ view: string; seat: W.MySeat }>(
      await call(f, "GET", "/reads/r1", "reader"),
    );
    expect(seen.view).toBe("seat");
    expect(seen.seat.order).toMatchObject({ id: orderId, status: "paid", refundableCents: 1000 });

    // A second chapter opens: the reader's own refund has closed.
    await db()
      .update(schema.readChapters)
      .set({ opensAt: new Date(Date.now() - 1000) })
      .where(eq(schema.readChapters.chapterId, "r1_ch1"));
    const later = await json<{ seat: W.MySeat }>(await call(f, "GET", "/reads/r1", "reader"));
    expect(later.seat.order?.refundableCents).toBe(0);
  });

  it("gives a removed reader the unopened share back, and a reader who leaves nothing", async () => {
    const f = fakeStripe();
    await seedRead("r1");
    await seedChapters("r1", 2, 2);
    await seatLeader("r1");
    const removed = await buySeat(f, "r1", "removed");
    const left = await buySeat(f, "r1", "left");

    expect((await post(f, "/reads/r1/seats/removed/ban", "leader")).status).toBe(200);
    expect(f.asked.refunds).toMatchObject([{ paymentIntentId: `pi_${removed}`, amountCents: 500 }]);
    expect(await seatOf("r1", "removed")).toMatchObject({ status: "banned" });
    expect((await paymentsOf(removed))[0]).toMatchObject({ refundedCents: 500 });

    expect((await call(f, "DELETE", "/reads/r1/seats/me", "left")).status).toBeLessThan(300);
    expect(await seatOf("r1", "left")).toMatchObject({ status: "left" });
    expect(f.asked.refunds).toHaveLength(1);
    expect(await orderOf(left)).toMatchObject({ status: "paid" });
  });

  it("refunds every paid seat when the leader cancels, and says beforehand what that comes to", async () => {
    const f = fakeStripe();
    await seedRead("r1");
    await seedChapters("r1", 2, 2);
    await seatLeader("r1");
    await buySeat(f, "r1", "ann");
    await buySeat(f, "r1", "bob");
    const { reads } = await json<{ reads: W.AccountRead[] }>(
      await call(f, "GET", "/account/reads", "leader"),
    );
    expect(reads).toMatchObject([{ outcome: "cancel", isPaid: true, refundCents: 1000 }]);

    const canceled = await post(f, "/reads/r1/cancel", "leader");
    expect(canceled.status).toBe(200);
    expect(f.asked.refunds.map((r) => r.amountCents)).toEqual([500, 500]);
    expect(await seatOf("r1", "ann")).toMatchObject({ status: "ended" });
    const after = await json<{ reads: W.AccountRead[] }>(
      await call(f, "GET", "/account/reads", "leader"),
    );
    expect(after.reads[0].refundCents).toBe(0);
  });

  it("stops the monthly seat of a co-leader who takes the read over, and pays them from then on", async () => {
    const f = fakeStripe();
    await seedRead("r1", { priceKind: "monthly" });
    await seedChapters("r1", 1, 3);
    await seatLeader("r1");
    const orderId = await buySeat(f, "r1", "co");
    await db()
      .update(schema.orders)
      .set({ stripeSubscriptionId: "sub_co" })
      .where(eq(schema.orders.id, orderId));
    await db()
      .update(schema.clubMembers)
      .set({ role: "moderator" })
      .where(eq(schema.clubMembers.userId, "co"));
    const unpaid = await post(f, "/reads/r1/hand-over", "leader", { userId: "co" });
    expect(await json<{ code: string }>(unpaid)).toMatchObject({ code: "payouts_required" });

    await db().insert(schema.leaderAccounts).values({
      userId: "co",
      stripeAccountId: "acct_co",
      status: "enabled",
      payoutsEnabled: true,
      currency: "usd",
    });
    expect((await post(f, "/reads/r1/hand-over", "leader", { userId: "co" })).status).toBe(200);
    expect(f.asked.ended).toEqual([{ id: "sub_co", when: "now" }]);
    // What was paid before the hand-over stays the old leader's.
    expect((await paymentsOf(orderId))[0]).toMatchObject({ leaderId: "leader" });
  });
});

describe("a leader who deletes their account", () => {
  it("has their canceled read refunded, the refunded share kept back and the rest paid out", async () => {
    const f = fakeStripe();
    await seedRead("r1");
    await seedChapters("r1", 2, 2);
    await seatLeader("r1");
    const orderId = await buySeat(f, "r1", "reader");
    const [payment] = await paymentsOf(orderId);
    const share = payment.transferCents ?? 0;
    expect(share).toBeGreaterThan(0);
    // Stripe holds the leader's share of this seat and 2000 more from older ones, all of it available.
    f.set.refuseReversal = true;
    f.set.balanceCents = share + 2000;

    expect((await call(f, "DELETE", "/account", "leader")).status).toBe(204);
    expect(f.asked.refunds).toMatchObject([{ paymentIntentId: `pi_${orderId}`, amountCents: 500 }]);
    // The refunded half of the share is kept back from the payout, whether Stripe has taken it yet or the job is about to.
    const back = Math.ceil(share / 2);
    expect(f.asked.payouts).toMatchObject([
      { accountId: "acct_leader", amountCents: share + 2000 - back },
    ]);
    expect(await db().select().from(schema.leaderAccounts)).toHaveLength(0);
    await sweep(f);
    expect(f.asked.reversals).toMatchObject([{ amountCents: back }]);
    expect((await paymentsOf(orderId))[0]).toMatchObject({ reversedCents: back, leaderId: null });
  });

  it("is paid nothing that a refund still waits on, and the job takes the share back once it can", async () => {
    const f = fakeStripe();
    await seedRead("r1");
    await seedChapters("r1", 2, 2);
    await seatLeader("r1");
    const orderId = await buySeat(f, "r1", "reader");
    const share = (await paymentsOf(orderId))[0].transferCents ?? 0;
    // The share is still on its way to the leader's balance: Stripe cannot take it back yet.
    f.set.refuseReversal = true;
    f.set.balanceCents = 0;
    f.set.pendingCents = share;

    expect((await call(f, "DELETE", "/account", "leader")).status).toBe(204);
    expect(f.asked.reversals).toHaveLength(0);
    expect(f.asked.payouts).toHaveLength(0);
    expect((await paymentsOf(orderId))[0]).toMatchObject({ reversedCents: 0, debtCents: 0 });

    f.set.balanceCents = share;
    f.set.pendingCents = 0;
    await sweep(f, new Date(Date.now() + 2 * 60 * 60_000));
    expect(f.asked.reversals).toMatchObject([{ amountCents: Math.ceil(share / 2) }]);
    expect((await paymentsOf(orderId))[0]).toMatchObject({ debtCents: 0 });
  });
});
