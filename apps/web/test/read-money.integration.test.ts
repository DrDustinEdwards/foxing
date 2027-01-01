// What a read's and a seat's own moves do to its money: the price a leader may set, the order on a reader's seat, and the refunds a
// removal, a cancel and a leader's deleted account set off.
import type * as W from "@foxing/types";
import {
  deleteAccount,
  finishEndedReads,
  leaderDomain,
  ordersRepo,
  readGate,
  schema,
} from "@foxing/core";
import { eq, gt, inArray } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Fake,
  adult,
  call,
  buySeat,
  paid,
  startSeat,
  fakeStripe,
  invoice,
  leaderOf,
  orderOf,
  paymentsOf,
  post,
  datedChapters,
  pricedRead,
  sweep,
} from "./money";
import { DAY, db, json, noMoney, seatOf, wipe } from "./test-api";

/** The leader's own seat, which the read's own routes ask for. */
const seatLeader = (readId: string, userId = "leader") =>
  db()
    .insert(schema.clubMembers)
    .values({ clubId: readId, userId, role: "owner", status: "active", joinedAt: new Date() });

/** Stripe's subscription behind a monthly seat's order. */
const subscribed = (orderId: string, stripeSubscriptionId: string) =>
  db().update(schema.orders).set({ stripeSubscriptionId }).where(eq(schema.orders.id, orderId));

const coLeader = (userId: string) =>
  db()
    .update(schema.clubMembers)
    .set({ role: "moderator" })
    .where(eq(schema.clubMembers.userId, userId));

const payable = (userId: string) =>
  db()
    .insert(schema.leaderAccounts)
    .values({
      userId,
      stripeAccountId: `acct_${userId}`,
      status: "enabled",
      payoutsEnabled: true,
      currency: "usd",
    });

/** A reader finishes the first `chapters` of read "r1"'s book. */
async function finish(userId: string, chapters: number, daysAgo: number) {
  const readThroughId = `rt_${userId}`;
  await db()
    .insert(schema.readThroughs)
    .values({ id: readThroughId, userId, bookId: "book_r1", startedAt: new Date(1) });
  await db()
    .insert(schema.readerChapters)
    .values(
      Array.from({ length: chapters }, (_, i) => ({
        readThroughId,
        userId,
        bookId: "book_r1",
        chapterId: `r1_ch${i}`,
        finishedAt: new Date(Date.now() - daysAgo * DAY),
        source: "done",
      })),
    );
}

/** A running monthly read with its leader seated. */
async function monthlyRead() {
  const f = fakeStripe();
  await pricedRead("r1", { priceKind: "monthly" });
  await datedChapters("r1", 1, 3);
  await seatLeader("r1");
  return f;
}

/** A co-leader paying monthly for their own seat; returns their order id. */
async function coLeaderSeat(f: Fake) {
  const orderId = await buySeat(f, "r1", "co");
  await subscribed(orderId, "sub_co");
  await coLeader("co");
  return orderId;
}

/** Stripe says the co-leader's subscription is gone: the seat it paid for is the new leader's own by now, and stays. */
async function keepsSeat(f: Fake, orderId: string) {
  f.set.subs.set("sub_co", { status: "canceled", orderId });
  await f.send("customer.subscription.deleted", { id: "sub_co", customer: "cus_co" });
  expect(await seatOf("r1", "co")).toMatchObject({ status: "active", role: "owner" });
}

beforeEach(wipe);

describe("a read's money", () => {
  it("takes a price only from a leader who can be paid, or from Foxing itself", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceCents: null, priceKind: null });
    await datedChapters("r1", 1, 2);
    const price = { price: { cents: 900, currency: "usd", kind: "once" } };
    await db().update(schema.leaderAccounts).set({ status: "incomplete" });
    const refused = await call(f, "PATCH", "/reads/r1", "leader", price);
    expect(refused.status).toBe(409);
    expect(await json<{ code: string }>(refused)).toMatchObject({ code: "payouts_required" });

    await db().update(schema.leaderAccounts).set({ status: "enabled" });
    expect((await call(f, "PATCH", "/reads/r1", "leader", price)).status).toBe(200);

    // admin@example.com is one of Foxing's administrators: a house read needs no Stripe account.
    await adult("admin");
    await pricedRead(
      "r2",
      { priceCents: null, priceKind: null, currentBookId: "book_r1" },
      "admin",
    );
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
    await pricedRead("r1");
    await datedChapters("r1", 1, 3);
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

  it("gives a removed reader the unopened share back, and a reader who leaves nothing by leaving", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await datedChapters("r1", 2, 2);
    await seatLeader("r1");
    const removed = await buySeat(f, "r1", "removed");
    const left = await buySeat(f, "r1", "left");

    expect((await post(f, "/reads/r1/seats/removed/ban", "leader")).status).toBe(200);
    expect(f.asked.refunds).toMatchObject([{ paymentIntentId: `pi_${removed}`, amountCents: 500 }]);
    expect(await seatOf("r1", "removed")).toMatchObject({ status: "banned" });
    expect((await paymentsOf(removed))[0]).toMatchObject({ refundedCents: 500 });

    expect((await call(f, "DELETE", "/reads/r1/seats/me", "left")).status).toBe(200);
    expect(await seatOf("r1", "left")).toMatchObject({ status: "left" });
    expect(f.asked.refunds).toHaveLength(1);
    expect(await orderOf(left)).toMatchObject({ status: "paid" });
  });

  it("refunds every paid seat when the leader cancels, and says beforehand what that comes to", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await datedChapters("r1", 2, 2);
    await seatLeader("r1");
    await buySeat(f, "r1", "ann");
    await buySeat(f, "r1", "bob");
    const { clubs } = await json<{ clubs: W.ClubHandover[] }>(
      await call(f, "GET", "/account/clubs", "leader"),
    );
    expect(clubs).toMatchObject([{ outcome: "cancel", refundCents: 1000 }]);

    const canceled = await post(f, "/reads/r1/cancel", "leader");
    expect(canceled.status).toBe(200);
    expect(f.asked.refunds.map((r) => r.amountCents)).toEqual([500, 500]);
    expect(await seatOf("r1", "ann")).toMatchObject({ status: "ended" });
    const after = await json<{ clubs: W.ClubHandover[] }>(
      await call(f, "GET", "/account/clubs", "leader"),
    );
    expect(after.clubs[0].refundCents).toBe(0);
  });

  it("refunds a deleted reader of a self-paced read by what they had finished", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { selfPaced: true });
    await datedChapters("r1", 4, 0);
    await seatLeader("r1");
    const some = await buySeat(f, "r1", "some");
    await finish("some", 3, -1);
    const none = await buySeat(f, "r1", "none");
    // Deleted before Foxing counted: nothing says what they had read.
    const before = await buySeat(f, "r1", "before");
    for (const id of ["some", "none", "before"]) await deleteAccount(db(), id, {}, noMoney(), []);
    await db()
      .update(schema.orders)
      .set({ chaptersFinished: null })
      .where(eq(schema.orders.id, before));
    expect(await orderOf(some)).toMatchObject({ userId: null, chaptersFinished: 3 });

    expect((await post(f, "/reads/r1/cancel", "leader")).status).toBe(200);
    expect(f.asked.refunds.map((r) => [r.paymentIntentId, r.amountCents]).sort()).toEqual(
      [
        [`pi_${none}`, 1000],
        [`pi_${some}`, 250],
      ].sort(),
    );
  });

  it("counts a self-paced read's chapters finished since the seat was paid for, and tells the leader first", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { selfPaced: true });
    await datedChapters("r1", 4, 0);
    await seatLeader("r1");
    const back = async (query: string, user = "leader") =>
      json<W.RefundsDue>(await call(f, "GET", `/reads/r1/refunds?why=${query}`, user));
    expect(await back("canceled")).toEqual({ cents: null, inApp: false });

    const reread = await buySeat(f, "r1", "reread");
    await finish("reread", 4, 400);
    const some = await buySeat(f, "r1", "some");
    await db()
      .update(schema.orderPayments)
      .set({ paidAt: new Date(Date.now() - 20 * DAY) });
    await finish("some", 3, 10);
    const old = await buySeat(f, "r1", "old");
    await db()
      .update(schema.orderPayments)
      .set({ paidAt: new Date(Date.now() - 60 * DAY) })
      .where(eq(schema.orderPayments.orderId, old));

    expect(await back("removed&userId=some")).toEqual({ cents: 250, inApp: false });
    expect(await back("canceled")).toEqual({ cents: 2250, inApp: false });
    expect(await back("finished")).toEqual({ cents: 1250, inApp: false });
    expect((await call(f, "GET", "/reads/r1/refunds?why=canceled", "some")).status).toBe(403);
    expect((await call(f, "GET", "/reads/r1/refunds?why=removed", "leader")).status).toBe(422);

    expect((await post(f, "/reads/r1/finish", "leader")).status).toBe(200);
    expect(f.asked.refunds).toMatchObject([
      { paymentIntentId: `pi_${reread}`, amountCents: 1000 },
      { paymentIntentId: `pi_${some}`, amountCents: 250 },
    ]);
    // All of it back ends the seat; a share of it does not, and nor does having paid long ago.
    expect((await seatOf("r1", "reread")).status).not.toBe("active");
    expect((await seatOf("r1", "some")).status).toBe("active");
    expect((await seatOf("r1", "old")).status).toBe("active");

    // Bought after the finish: a finish asked for again owes it nothing.
    await buySeat(f, "r1", "late");
    expect((await post(f, "/reads/r1/finish", "leader")).status).toBe(200);
    expect(f.asked.refunds).toHaveLength(2);
  });

  it("refunds the unopened share when a dated read is finished early, and opens nothing more", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await datedChapters("r1", 3, 7);
    await seatLeader("r1");
    const orderId = await buySeat(f, "r1", "reader");
    const due = await call(f, "GET", "/reads/r1/refunds?why=finished", "leader");
    expect(await json(due)).toEqual({ cents: 700, inApp: false });
    expect((await post(f, "/reads/r1/finish", "leader")).status).toBe(200);
    expect(f.asked.refunds).toMatchObject([{ paymentIntentId: `pi_${orderId}`, amountCents: 700 }]);
    expect((await seatOf("r1", "reader")).status).toBe("active");

    // A day on, the other chapters' dates have come: they stay closed, and nothing more or less is owed.
    const at = (days: number) => new Date(Date.now() - days * DAY);
    await db()
      .update(schema.readChapters)
      .set({ opensAt: at(1) })
      .where(gt(schema.readChapters.opensAt, new Date()));
    await db()
      .update(schema.readChapters)
      .set({ opensAt: at(9) })
      .where(inArray(schema.readChapters.chapterId, ["r1_ch0", "r1_ch1", "r1_ch2"]));
    await db()
      .update(schema.clubs)
      .set({ finishedAt: at(2) });
    const gate = await readGate(db(), "reader", "r1");
    expect(gate?.chapters.map((c) => gate.isOpen(c.chapterId))).toEqual([
      ...Array.from({ length: 3 }, () => true),
      ...Array.from({ length: 7 }, () => false),
    ]);
    expect(await ordersRepo.readClock(db(), "r1", new Date())).toMatchObject({ opened: 3 });
    expect((await post(f, "/reads/r1/finish", "leader")).status).toBe(200);
    expect(f.asked.refunds).toHaveLength(1);
  });

  it("leaves a monthly seat bought after the finish alone when the finish is asked for again", async () => {
    const f = fakeStripe();
    await pricedRead("r1", {
      selfPaced: true,
      priceKind: "monthly",
      finishedAt: new Date(Date.now() - DAY),
    });
    await datedChapters("r1", 4, 0);
    await seatLeader("r1");
    const orderId = await buySeat(f, "r1", "late");
    await subscribed(orderId, "sub_late");
    await adult("paying");
    const open = await startSeat(f, "r1", "paying");
    expect((await post(f, "/reads/r1/finish", "leader")).status).toBe(200);
    expect(f.asked.ended).toEqual([]);
    expect(f.asked.expired).toEqual([]);
    expect(await orderOf(orderId)).toMatchObject({ status: "paid" });
    expect(await orderOf(open)).toMatchObject({ status: "pending" });
  });

  it("asks Stripe again when a removal, a leave or a cancel is asked again after Stripe failed", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceKind: "monthly" });
    await datedChapters("r1", 2, 2, Date.now() - 40 * DAY);
    await seatLeader("r1");
    for (const [user, sub] of [
      ["removed", "sub_removed"],
      ["left", "sub_left"],
      ["stays", "sub_stays"],
    ]) {
      const orderId = await buySeat(f, "r1", user);
      await subscribed(orderId, sub);
    }
    f.set.down = true;
    expect((await post(f, "/reads/r1/seats/removed/ban", "leader")).status).toBe(500);
    expect((await call(f, "DELETE", "/reads/r1/seats/me", "left")).status).toBe(500);
    expect(await seatOf("r1", "removed")).toMatchObject({ status: "active" });
    expect(await seatOf("r1", "left")).toMatchObject({ status: "active" });
    f.set.down = false;
    expect((await post(f, "/reads/r1/seats/removed/ban", "leader")).status).toBe(200);
    expect((await call(f, "DELETE", "/reads/r1/seats/me", "left")).status).toBe(200);
    expect(f.asked.ended.map((e) => e.id)).toEqual(["sub_removed", "sub_left"]);

    f.set.down = true;
    expect((await post(f, "/reads/r1/cancel", "leader")).status).toBe(500);
    // Readers were told before Stripe was asked.
    const told = await db().select().from(schema.notifications);
    expect(told.filter((n) => n.type === "read_cancelled")).toMatchObject([
      // codespell:ignore
      { userId: "stays", body: "Any refund you are due is on its way." },
    ]);
    f.set.down = false;
    expect((await post(f, "/reads/r1/cancel", "leader")).status).toBe(200);
    expect(f.asked.ended.map((e) => e.id)).toContain("sub_stays");
    expect(
      (await db().select().from(schema.notifications)).filter((n) => n.type === "read_cancelled"), // codespell:ignore
    ).toHaveLength(1);
  });

  it("stops the monthly seats of a published read whose leader takes its price away, at the end of what is paid for", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceKind: "monthly" });
    const orderId = await buySeat(f, "r1", "reader");
    await subscribed(orderId, "sub_1");
    await adult("open");
    const open = await startSeat(f, "r1", "open");

    expect((await call(f, "PATCH", "/reads/r1", "leader", { about: "New words." })).status).toBe(
      200,
    );
    expect(f.asked.ended).toEqual([]);
    // Stripe first: a price it could not stop charging stays.
    f.set.down = true;
    expect((await call(f, "PATCH", "/reads/r1", "leader", { price: null })).status).toBe(500);
    expect((await db().select().from(schema.clubs))[0]).toMatchObject({ priceCents: 1000 });
    f.set.down = false;
    expect((await call(f, "PATCH", "/reads/r1", "leader", { price: null })).status).toBe(200);
    expect(f.asked.ended).toEqual([{ id: "sub_1", when: "period_end" }]);
    expect(await orderOf(open)).toMatchObject({ status: "expired" });
    expect(await seatOf("r1", "reader")).toMatchObject({ status: "active" });
  });

  it("stops the monthly seats of a published read whose price is now paid once, and leaves them at a new monthly price", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceKind: "monthly" });
    await subscribed(await buySeat(f, "r1", "reader"), "sub_1");
    const price = (kind: string, cents = 1500) =>
      call(f, "PATCH", "/reads/r1", "leader", { price: { cents, currency: "usd", kind } });

    expect((await price("monthly")).status).toBe(200);
    expect(f.asked.ended).toEqual([]);
    expect((await price("once")).status).toBe(200);
    expect(f.asked.ended).toEqual([{ id: "sub_1", when: "period_end" }]);
    expect(await seatOf("r1", "reader")).toMatchObject({ status: "active" });
    // Nothing sold once is stopped when the price becomes a monthly one.
    expect((await price("monthly")).status).toBe(200);
    expect(f.asked.ended).toHaveLength(1);
  });

  it("stops a club's yearly dues when they become monthly", async () => {
    const f = fakeStripe();
    await pricedRead("c1", { priceKind: "yearly" });
    await subscribed(await buySeat(f, "c1", "reader"), "sub_year");
    const price = { cents: 300, currency: "usd", kind: "monthly" };
    expect((await call(f, "PATCH", "/clubs/c1", "leader", { price })).status).toBe(200);
    expect(f.asked.ended).toEqual([{ id: "sub_year", when: "period_end" }]);
  });

  it("stops the monthly seats of a read that finished by itself", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceKind: "monthly" });
    await datedChapters("r1", 3, 0);
    const orderId = await buySeat(f, "r1", "reader");
    // Its last chapter opened fifteen days ago and nobody tapped Finish: it sells no more seats.
    await db()
      .update(schema.readChapters)
      .set({ opensAt: new Date(Date.now() - 15 * DAY) });
    await adult("late");
    expect((await post(f, "/reads/r1/checkout", "late")).status).toBe(409);
    await subscribed(orderId, "sub_1");
    expect(await finishEndedReads(f.m)).toBe(1);
    expect(f.asked.ended).toEqual([{ id: "sub_1", when: "now" }]);
    expect(await finishEndedReads(f.m)).toBe(0);
  });

  it("a leader cannot delete a read that took money; an admin's delete refunds its seats first, whatever its price is now", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await datedChapters("r1", 1, 3);
    await buySeat(f, "r1", "reader");
    expect((await call(f, "DELETE", "/reads/r1", "leader")).status).toBe(409);
    await db().update(schema.clubs).set({ priceCents: null, priceKind: null });
    await adult("admin");
    const asked = await call(f, "DELETE", "/admin/clubs/r1", "admin");
    expect(f.asked.refunds).toEqual([]);
    const { confirm } = (await asked.json()) as { confirm: { token: string } };
    const body = { confirm: confirm.token };
    expect((await call(f, "DELETE", "/admin/clubs/r1", "admin", body)).status).toBe(200);
    expect(f.asked.refunds).toMatchObject([{ amountCents: 1000 }]);
  });

  it("totals what a cancel would give back for a read with more seats than one query can ask about", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await datedChapters("r1", 1, 1);
    const paidAt = new Date();
    for (let i = 0; i < 120; i += 5) {
      const ids = Array.from({ length: 5 }, (_, k) => `o${i + k}`);
      await db()
        .insert(schema.orders)
        .values(
          ids.map((id) => ({
            id,
            kind: "seat",
            clubId: "r1",
            priceKind: "once",
            amountCents: 1000,
            currency: "usd",
            status: "paid",
            transfer: "leader",
          })),
        );
      await db()
        .insert(schema.orderPayments)
        .values(ids.map((id) => ({ orderId: id, amountCents: 1000, paidAt })));
    }
    const { clubs } = await json<{ clubs: W.ClubHandover[] }>(
      await call(f, "GET", "/account/clubs", "leader"),
    );
    expect(clubs[0].refundCents).toBe(120_000);
  });

  it("gives a co-leader who takes the read over its coming payments, and their own seat stops being paid for", async () => {
    const f = await monthlyRead();
    const orderId = await coLeaderSeat(f);
    const other = await buySeat(f, "r1", "reader");
    const unpaid = await post(f, "/reads/r1/hand-over", "leader", { userId: "co" });
    expect(await json<{ code: string }>(unpaid)).toMatchObject({ code: "payouts_required" });

    await payable("co");
    expect((await post(f, "/reads/r1/hand-over", "leader", { userId: "co" })).status).toBe(200);
    expect(f.asked.ended).toEqual([{ id: "sub_co", when: "now" }]);
    await keepsSeat(f, orderId);
    // What was paid before the hand-over stays the old leader's; the next month's is the new leader's.
    expect((await paymentsOf(orderId))[0]).toMatchObject({ leaderId: "leader" });
    await invoice(f, "in_2", { sub: "sub_reader", orderId: other });
    const months = await paymentsOf(other);
    expect(months.map((p) => p.leaderId).sort()).toEqual(["co", "leader"]);
  });

  it("writes a payment under the order's terms as they are now, not as they were when the order was read", async () => {
    const f = await monthlyRead();
    const orderId = await buySeat(f, "r1", "reader");
    const read = await ordersRepo.getOrder(db(), orderId);
    if (!read) throw new Error("no order");
    await db().update(schema.orders).set({ transfer: "none" }).where(eq(schema.orders.id, orderId));
    await db().batch([
      ordersRepo.insertPaymentStmt(db(), read, {
        stripePaymentIntentId: "pi_late",
        amountCents: 1000,
        paidAt: new Date(),
      }),
    ]);
    const late = (await paymentsOf(orderId)).find((p) => p.stripePaymentIntentId === "pi_late");
    expect(late).toMatchObject({ leaderId: null });
  });

  it("moves a read's coming payments to Foxing when an administrator takes it over", async () => {
    const f = await monthlyRead();
    const orderId = await buySeat(f, "r1", "reader");
    await adult("admin");
    await seatLeader("r1", "admin");
    await coLeader("admin");
    expect((await post(f, "/reads/r1/hand-over", "leader", { userId: "admin" })).status).toBe(200);
    expect(await orderOf(orderId)).toMatchObject({ transfer: "none" });
  });
});

/** A $30 read whose co-leader can be paid, so it is handed on, not canceled, when its leader goes. */
async function handedOnRead() {
  const f = fakeStripe();
  await pricedRead("r1", { priceCents: 3000 });
  await seatLeader("r1");
  await adult("co");
  await seatLeader("r1", "co");
  await coLeader("co");
  await payable("co");
  return f;
}

describe("a leader who deletes their account", () => {
  it("has their canceled read refunded, and is paid all that Stripe holds for them a month after", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await datedChapters("r1", 2, 2);
    await seatLeader("r1");
    const orderId = await buySeat(f, "r1", "reader");
    const [{ transferCents, cardFeeCents }] = await paymentsOf(orderId);
    const share = transferCents ?? 0;
    expect(share).toBeGreaterThan(0);
    // The share is still on its way to the leader's balance: Stripe cannot take it back yet.
    f.set.refuseReversal = true;
    f.set.pendingCents = share;

    expect((await call(f, "DELETE", "/account", "leader")).status).toBe(204);
    expect(f.asked.refunds).toMatchObject([{ paymentIntentId: `pi_${orderId}`, amountCents: 500 }]);
    expect(await seatOf("r1", "reader")).toBeUndefined(); // the read went with the account
    expect(f.asked.payouts).toHaveLength(0);
    expect(await db().select().from(schema.leaderAccounts)).toHaveLength(0);
    expect(await db().select().from(schema.leftLeaders)).toMatchObject([
      { stripeAccountId: "acct_leader" },
    ]);

    // Their row is gone; the job still finds their Stripe account through the transfer and takes back half the share and half
    // the card fee, for the half that was refunded.
    await sweep(f);
    expect((await paymentsOf(orderId))[0]).toMatchObject({ reversedCents: 0, debtCents: 0 });
    f.set.balanceCents = share;
    f.set.pendingCents = 0;
    f.set.refuseReversal = false;
    await sweep(f);
    const back = Math.ceil((share + cardFeeCents) / 2);
    expect(f.asked.reversals).toMatchObject([{ amountCents: back }]);
    expect((await paymentsOf(orderId))[0]).toMatchObject({ debtCents: 0, leaderId: null });

    // Nothing is paid out while a seat can still be refunded. After that all of it is, however little.
    f.set.balanceCents = share - back;
    const day = (n: number) => new Date(Date.now() + n * DAY);
    expect(await leaderDomain.payLeaders(f.m, day(29))).toEqual({ paid: 0 });
    expect(await leaderDomain.payLeaders(f.m, day(31))).toEqual({ paid: 1 });
    expect(f.asked.payouts).toMatchObject([
      { accountId: "acct_leader", amountCents: share - back },
    ]);
    // The account is kept while the payout could still come back from the bank, and let go after.
    f.set.balanceCents = 0;
    f.set.payoutList = [
      {
        id: "po_1",
        amountCents: share - back,
        status: "paid",
        sentAt: day(33).getTime(),
        arrivesAt: day(33).getTime(),
      },
    ];
    expect(await leaderDomain.payLeaders(f.m, day(35))).toEqual({ paid: 0 });
    expect(await db().select().from(schema.leftLeaders)).toHaveLength(1);
    expect(await leaderDomain.payLeaders(f.m, day(41))).toEqual({ paid: 0 });
    expect(await db().select().from(schema.leftLeaders)).toHaveLength(0);
  });

  it("has the seats of a finished read that goes with them refunded as a cancel would, and is told so first", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { selfPaced: true, finishedAt: new Date(Date.now() - DAY) });
    await datedChapters("r1", 4, 0);
    await seatLeader("r1");
    const long = await buySeat(f, "r1", "long");
    await db()
      .update(schema.orderPayments)
      .set({ paidAt: new Date(Date.now() - 41 * DAY) });
    const late = await buySeat(f, "r1", "late");
    const { clubs } = await json<{ clubs: W.ClubHandover[] }>(
      await call(f, "GET", "/account/clubs", "leader"),
    );
    expect(clubs).toMatchObject([{ refundCents: 2000 }]);
    expect((await call(f, "DELETE", "/account", "leader")).status).toBe(204);
    expect(f.asked.refunds.map((r) => [r.paymentIntentId, r.amountCents]).sort()).toEqual(
      [
        [`pi_${late}`, 1000],
        [`pi_${long}`, 1000],
      ].sort(),
    );
  });

  it("is still sent a share that had not been sent, and is not paid out what a bank may take back", async () => {
    const f = await handedOnRead();
    // One seat's share has been sent; the other's payment arrived a moment before the leader left.
    const sent = await buySeat(f, "r1", "one");
    await adult("two");
    const unsent = await startSeat(f, "r1", "two");
    await paid(f, unsent);
    expect((await call(f, "DELETE", "/account", "leader")).status).toBe(204);
    expect(f.asked.refunds).toHaveLength(0);
    expect((await paymentsOf(unsent))[0]).toMatchObject({
      leaderId: null,
      leaderAccount: "acct_leader",
      transferCents: null,
    });

    await sweep(f);
    const [late] = await paymentsOf(unsent);
    expect(late.transferCents).toBe(2646);
    expect(f.asked.transfers.at(-1)).toMatchObject({ accountId: "acct_leader", amountCents: 2646 });

    // A bank disputes the first seat: its share, and the card fee the leader would bear, stay in their Stripe balance.
    const dispute = { id: "dp_1", payment_intent: `pi_${sent}`, amount: 3000 };
    await f.send("charge.dispute.created", { ...dispute, status: "needs_response" });
    f.set.balanceCents = 5292;
    const after = new Date(Date.now() + 31 * DAY);
    await leaderDomain.payLeaders(f.m, after);
    expect(f.asked.payouts.find((p) => p.accountId === "acct_leader")).toMatchObject({
      amountCents: 5292 - 2646 - 59,
    });
    // The bank gives the money back to the buyer: the departed leader bears Stripe's fee for it too.
    await f.send("charge.dispute.closed", { ...dispute, status: "lost" });
    expect((await paymentsOf(sent))[0].disputeFeeCents).toBe(1500);
  });

  it("keeps their Stripe account while a share of theirs has yet to be sent", async () => {
    const f = await handedOnRead();
    // A bank disputes the payment before its share is sent, and the leader leaves.
    await adult("one");
    const orderId = await startSeat(f, "r1", "one");
    await paid(f, orderId);
    const dispute = { id: "dp_1", payment_intent: `pi_${orderId}`, amount: 3000 };
    await f.send("charge.dispute.created", { ...dispute, status: "needs_response" });
    expect((await call(f, "DELETE", "/account", "leader")).status).toBe(204);
    const day = (n: number) => new Date(Date.now() + n * DAY);
    await leaderDomain.payLeaders(f.m, day(31));
    expect(await db().select().from(schema.leftLeaders)).toHaveLength(1);
    // The bank decides for Foxing two months on: the share is sent, and then paid out.
    await f.send("charge.dispute.closed", { ...dispute, status: "won" });
    await sweep(f);
    expect(f.asked.transfers.at(-1)).toMatchObject({ accountId: "acct_leader", amountCents: 2646 });
    f.set.balanceCents = 2646;
    await leaderDomain.payLeaders(f.m, day(62));
    expect(f.asked.payouts.find((p) => p.accountId === "acct_leader")).toMatchObject({
      amountCents: 2646,
    });
  });

  it("is given up on after a year, with what Stripe still holds logged for a person", async () => {
    const f = fakeStripe();
    await db()
      .insert(schema.leftLeaders)
      .values({ stripeAccountId: "acct_gone", currency: "usd", leftAt: new Date(0) });
    f.client.getLeaderBalance = async () => {
      throw new Error("account closed");
    };
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await leaderDomain.payLeaders(f.m, new Date(366 * DAY))).toEqual({ paid: 0 });
    expect(logged.mock.calls.flat().join(" ")).toContain("billing_leader_left_unpaid");
    logged.mockRestore();
    expect(await db().select().from(schema.leftLeaders)).toHaveLength(0);
  });

  it("who is still a leader, because the deletion did not go through, is not paid as one who left", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await db()
      .insert(schema.leftLeaders)
      .values({ stripeAccountId: "acct_leader", currency: "usd", leftAt: new Date(0) });
    f.set.balanceCents = 1200;
    expect(await leaderDomain.payLeaders(f.m)).toEqual({ paid: 0 });
    expect(await db().select().from(schema.leftLeaders)).toHaveLength(0);
  });

  it("hands a read to its co-leader, whose own monthly seat stops being paid for", async () => {
    const f = await monthlyRead();
    await coLeaderSeat(f);
    await payable("co");
    const orderId = (await db().select().from(schema.orders))[0].id;
    expect((await call(f, "DELETE", "/account", "leader")).status).toBe(204);
    expect(f.asked.ended).toEqual([{ id: "sub_co", when: "now" }]);
    expect(f.asked.refunds).toHaveLength(0);
    expect((await db().select().from(schema.clubs))[0]).toMatchObject({ creatorId: "co" });
    await keepsSeat(f, orderId);
  });
});
