// A seat in a read: buying it, the leader's share, and every way its money comes back.
import { ordersDomain, ordersRepo, paymentsRepo, schema, seatBilling } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  type Fake,
  adult,
  buySeat,
  fakeStripe,
  invoice,
  orderOf,
  paid,
  paymentsOf,
  post,
  profileOf,
  datedChapters,
  pricedRead,
  startSeat,
  subscribe,
  sweep,
} from "./money";
import { callApi, seedUser, DAY, db, json, seatOf, wipe } from "./test-api";

beforeEach(wipe);

describe("a seat", () => {
  it("needs an adult buyer and a leader who can be paid", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await seedUser("minor");
    const refused = await post(f, "/reads/r1/checkout", "minor");
    expect(refused.status).toBe(403);
    expect(await json<{ code: string }>(refused)).toMatchObject({ code: "adult_required" });
    const confirmed = await json<{ adultConfirmedAt: number }>(await post(f, "/me/adult", "minor"));
    expect(confirmed.adultConfirmedAt).toBeGreaterThan(0);

    await db().update(schema.leaderAccounts).set({ status: "incomplete" });
    const unpaid = await post(f, "/reads/r1/checkout", "minor");
    expect(unpaid.status).toBe(409);
    expect(await json<{ code: string }>(unpaid)).toMatchObject({ code: "payouts_required" });
    expect(f.asked.sessions).toHaveLength(0);
  });

  it("is held while its buyer pays, and theirs once Stripe says paid", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("reader");
    const orderId = await startSeat(f, "r1", "reader", { ownCopy: true, shareEmail: true });
    expect(f.asked.sessions[0]).toMatchObject({
      line: { name: "Seat in Read r1", amountCents: 1000, currency: "usd", interval: null },
      idempotencyKey: `checkout:${orderId}`,
      refunds: expect.stringContaining("7 days after you pay"),
    });
    const held = await seatOf("r1", "reader");
    expect(held).toMatchObject({ status: "pending_payment", ownCopy: true, shareEmail: true });
    expect(held.payBy?.getTime()).toBeGreaterThan(Date.now());
    // The page they come back to polls this until Stripe's event has arrived.
    const before = await json<{ order: { status: string } }>(
      await callApi(f.api, `/orders/${orderId}`, { user: "reader" }),
    );
    expect(before.order.status).toBe("pending");
    expect((await callApi(f.api, `/orders/${orderId}`, { user: "leader" })).status).toBe(404);

    expect(await paid(f, orderId)).toBe("done");
    expect(await seatOf("r1", "reader")).toMatchObject({ status: "active", payBy: null });
    expect(await orderOf(orderId)).toMatchObject({
      status: "paid",
      stripePaymentIntentId: `pi_${orderId}`,
      transfer: "leader",
    });
    expect((await profileOf("reader")).stripeCustomerId).toBe("cus_1");
    expect(await db().select().from(schema.notifications)).toMatchObject([
      { userId: "reader", type: "seat_confirmed" },
    ]);
    // A seat is not Plus.
    expect((await profileOf("reader")).subscriptionTier).toBe("free");

    // Nothing moves on the event itself; the five-minute job sends the leader's share.
    expect(f.asked.transfers).toHaveLength(0);
    await sweep(f);
    // The leader gets 90% of what is left after the card fee: (1000 - 59) * 0.9 = 846, and Foxing 95.
    const [payment] = await paymentsOf(orderId);
    expect(f.asked.transfers).toEqual([
      {
        group: null,
        accountId: "acct_leader",
        amountCents: 846,
        currency: "usd",
        chargeId: `ch_pi_${orderId}`,
        orderId,
        idempotencyKey: `transfer:${payment.id}`,
      },
    ]);
    expect(await paymentsOf(orderId)).toMatchObject([
      {
        amountCents: 1000,
        cardFeeCents: 59,
        feeCents: 95,
        leaderId: "leader",
        transferCents: 846,
        stripeTransferId: "tr_1",
      },
    ]);
    expect(await orderOf(orderId)).toMatchObject({ cardFeeCents: 59, feeCents: 95 });

    // Stripe delivering the same payment under a second event id pays nobody twice.
    await paid(f, orderId);
    await sweep(f);
    expect(f.asked.transfers).toHaveLength(1);
    expect(await paymentsOf(orderId)).toHaveLength(1);
    const mine = await json<{ orders: { id: string; refundableCents: number }[] }>(
      await callApi(f.api, "/orders", { user: "reader" }),
    );
    expect(mine.orders).toMatchObject([{ id: orderId, refundableCents: 1000 }]);
  });

  it("waits to pay the leader until Stripe has written the card fee", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    f.set.cardFeeCents = null;
    const orderId = await buySeat(f, "r1", "reader");
    expect(f.asked.transfers).toHaveLength(0);
    f.set.cardFeeCents = 59;
    await sweep(f);
    expect(f.asked.transfers).toHaveLength(1);
    expect((await paymentsOf(orderId))[0].settledAt).not.toBeNull();
  });

  it("keeps all of a house read's money with Foxing", async () => {
    const f = fakeStripe();
    // admin@example.com is one of Foxing's administrators, and has no leader account.
    await adult("admin");
    await pricedRead("house", {}, "admin");
    const orderId = await buySeat(f, "house", "reader");
    expect(await orderOf(orderId)).toMatchObject({
      transfer: "none",
      status: "paid",
      feeCents: 941,
    });
    expect(f.asked.transfers).toHaveLength(0);
  });

  it("is not kept from a buyer by a hold whose time to pay has passed", async () => {
    const f = fakeStripe();
    await pricedRead("full", { maxMembers: 1 });
    await adult("a");
    await adult("b");
    const first = await startSeat(f, "full", "a");
    expect((await post(f, "/reads/full/checkout", "b")).status).toBe(409);
    // The sweep has not yet taken the lapsed hold back; it takes no seat all the same.
    await db()
      .update(schema.clubMembers)
      .set({ payBy: new Date(Date.now() - 1000) })
      .where(eq(schema.clubMembers.userId, "a"));
    const second = await startSeat(f, "full", "b");
    expect(await seatOf("full", "b")).toMatchObject({ status: "pending_payment" });
    // Stripe's word of the first payment comes after the place went: it seats nobody past the limit.
    await paid(f, second);
    await paid(f, first);
    expect((await seatOf("full", "b"))?.status).toBe("active");
    expect((await seatOf("full", "a"))?.status).toBe("pending_payment");
  });

  it("is not asked for, and no place is held, while Stripe is not set up", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    f.m.client.notConfigured = true;
    expect((await post(f, "/reads/r1/checkout", "ann")).status).toBe(503);
    expect(await seatOf("r1", "ann")).toBeUndefined();
    expect(await db().select().from(schema.orders)).toHaveLength(0);
  });

  it("is not sold when the read is full, unapproved, private or not selling", async () => {
    const f = fakeStripe();
    await pricedRead("full", { maxMembers: 1 });
    await adult("a");
    await adult("b");
    await startSeat(f, "full", "a");
    const full = await post(f, "/reads/full/checkout", "b");
    expect(full.status).toBe(409);
    expect(await json<{ code: string }>(full)).toMatchObject({ code: "read_full" });
    // The refused buyer holds no claim and no seat.
    expect(await seatOf("full", "b")).toBeUndefined();
    expect(
      (await db().select().from(schema.orders)).filter((o) => o.status === "pending"),
    ).toHaveLength(1);

    await pricedRead("approval", { memberApproval: true });
    const unapproved = await post(f, "/reads/approval/checkout", "b");
    expect(await json<{ code: string }>(unapproved)).toMatchObject({ code: "payment_required" });
    // The leader's yes is a seat waiting for payment.
    await db()
      .insert(schema.clubMembers)
      .values({
        clubId: "approval",
        userId: "b",
        status: "pending_payment",
        payBy: new Date(Date.now() + 3 * DAY),
      });
    await startSeat(f, "approval", "b");
    // Starting to pay never shortens the three days the leader's yes gave.
    expect((await seatOf("approval", "b")).payBy?.getTime()).toBeGreaterThan(Date.now() + 2 * DAY);

    await pricedRead("private", { visibility: "private", joinCode: "sesame" });
    expect((await post(f, "/reads/private/checkout", "b")).status).toBe(404);
    await startSeat(f, "private", "b", { code: "sesame" });

    await pricedRead("draft", { publishedAt: null });
    expect((await post(f, "/reads/draft/checkout", "b")).status).toBe(409);
    expect((await post(f, "/reads/full/checkout", "leader")).status).toBe(409);
  });

  it("goes back when nobody pays for it", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { maxMembers: 1 });
    await adult("a");
    await adult("b");
    const orderId = await startSeat(f, "r1", "a");
    const later = new Date(Date.now() + 36 * 60_000);
    expect(await sweep(f, later)).toMatchObject({ seatsFreed: 1 });
    expect((await seatOf("r1", "a")).status).toBe("left");
    await f.send("checkout.session.expired", {
      id: `cs_${orderId}`,
      metadata: { order_id: orderId },
    });
    expect((await orderOf(orderId)).status).toBe("expired");
    // The seat is free for the next buyer.
    await startSeat(f, "r1", "b");
    // A checkout Stripe never reported as expired is closed after a day.
    expect(await sweep(f, new Date(Date.now() + 26 * 60 * 60_000))).toMatchObject({
      ordersExpired: 1,
    });
    // Someone who was asked in keeps the invitation.
    await pricedRead("r2");
    await db().insert(schema.clubMembers).values({
      clubId: "r2",
      userId: "a",
      status: "invited",
      invitedBy: "leader",
    });
    await startSeat(f, "r2", "a");
    await sweep(f, later);
    expect((await seatOf("r2", "a")).status).toBe("invited");
  });

  it("is refunded to someone removed while they were paying", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("reader");
    const orderId = await startSeat(f, "r1", "reader");
    await db().update(schema.clubMembers).set({ status: "banned" });
    await paid(f, orderId);
    expect((await seatOf("r1", "reader")).status).toBe("banned");
    await sweep(f);
    await sweep(f);
    expect(f.asked.refunds).toMatchObject([
      { paymentIntentId: `pi_${orderId}`, amountCents: 1000 },
    ]);
    expect(await orderOf(orderId)).toMatchObject({ status: "refunded", refundedCents: 1000 });
    // Nothing was sent to the leader for a payment that went straight back.
    expect(f.asked.transfers).toHaveLength(0);
  });
});

describe("a refund", () => {
  it("is the buyer's in full until the second chapter opens, and takes the leader's share back", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await datedChapters("r1", 1, 3);
    const orderId = await buySeat(f, "r1", "reader");
    const res = await post(f, `/orders/${orderId}/refund`, "reader");
    expect(res.status).toBe(200);
    expect(await json<{ order: Record<string, unknown> }>(res)).toMatchObject({
      order: { status: "refunded", refundedCents: 1000, refundableCents: 0 },
    });
    expect(f.asked.refunds).toMatchObject([
      {
        paymentIntentId: `pi_${orderId}`,
        amountCents: 1000,
        idempotencyKey: expect.stringMatching(/:1000$/),
      },
    ]);
    await sweep(f);
    // The leader gives back the whole share, and owes the card fee Stripe kept.
    expect(f.asked.reversals).toMatchObject([{ transferId: "tr_1", amountCents: 846 }]);
    expect((await seatOf("r1", "reader")).status).toBe("ended");
    expect((await paymentsOf(orderId))[0]).toMatchObject({
      refundedCents: 1000,
      reversedCents: 846,
      debtCents: 59,
    });
    // Stripe's own event for the same refund changes nothing more.
    await f.send("charge.refunded", { payment_intent: `pi_${orderId}`, amount_refunded: 1000 });
    await sweep(f);
    expect(f.asked.reversals).toHaveLength(1);
    expect((await post(f, `/orders/${orderId}/refund`, "reader")).status).toBe(409);
  });

  it("is refused to the buyer once the second chapter has opened, but the leader may give it", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await datedChapters("r1", 2, 2);
    const orderId = await buySeat(f, "r1", "reader");
    expect((await post(f, `/orders/${orderId}/refund`, "reader")).status).toBe(409);
    expect((await post(f, `/orders/${orderId}/refund`, "stranger")).status).toBe(404);
    expect(f.asked.refunds).toHaveLength(0);
    expect((await post(f, `/orders/${orderId}/refund`, "leader")).status).toBe(200);
    expect(f.asked.refunds).toMatchObject([{ amountCents: 1000 }]);
  });

  it("is written as Stripe has it: nothing when Stripe refuses, and all of it when it went back there already", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await datedChapters("r1", 1, 3);
    const orderId = await buySeat(f, "r1", "reader");
    f.set.refuseRefund = true;
    expect((await post(f, `/orders/${orderId}/refund`, "reader")).status).toBe(500);
    expect(await orderOf(orderId)).toMatchObject({ status: "paid", refundedCents: 0 });
    expect((await seatOf("r1", "reader")).status).toBe("active");
    // Refunded in Stripe's dashboard, and its event not yet heard: asking again finds it there.
    f.set.refunded.set(`pi_${orderId}`, 1000);
    expect((await post(f, `/orders/${orderId}/refund`, "reader")).status).toBe(200);
    expect(await orderOf(orderId)).toMatchObject({ status: "refunded", refundedCents: 1000 });
  });

  it("counts a chapter still a draft on its day as not opened", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await datedChapters("r1", 2, 2);
    const orderId = await buySeat(f, "r1", "reader");
    await db().update(schema.bookChapters).set({ status: "draft" });
    expect((await post(f, `/orders/${orderId}/refund`, "reader")).status).toBe(200);
  });

  it("gives back the unopened share when the leader removes a reader or cancels the read", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await datedChapters("r1", 3, 1);
    const removed = await buySeat(f, "r1", "removed");
    const stays = await buySeat(f, "r1", "stays");
    await adult("paying");
    const open = await startSeat(f, "r1", "paying");

    // One chapter of four is unopened: a quarter of the price.
    expect(await ordersDomain.refundSeat(f.m, "r1", "removed")).toBe(250);
    expect(f.asked.refunds).toMatchObject([{ paymentIntentId: `pi_${removed}`, amountCents: 250 }]);
    // A quarter of the leader's share and of the card fee: ceil((846 + 59) * 250 / 1000).
    await sweep(f);
    expect(f.asked.reversals).toMatchObject([{ amountCents: 227 }]);
    expect(await orderOf(removed)).toMatchObject({ status: "paid", refundedCents: 250 });

    expect(await ordersDomain.closeReadBilling(f.m, "r1", "canceled")).toBe(1);
    expect(f.asked.refunds[1]).toMatchObject({ paymentIntentId: `pi_${stays}`, amountCents: 250 });
    // The checkout still open is closed at Stripe, so nobody can pay for a canceled read.
    expect(f.asked.expired).toEqual([`cs_${open}`]);
    expect((await orderOf(open)).status).toBe("expired");
  });

  it("the leader's balance cannot cover becomes a debt taken from their next payment", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const first = await buySeat(f, "r1", "one");
    f.set.refuseReversal = true;
    await post(f, `/orders/${first}/refund`, "leader");
    await sweep(f);
    // The share and the card fee on it.
    expect((await paymentsOf(first))[0]).toMatchObject({ reversedCents: 0, debtCents: 905 });
    // Written down once; the debt does not grow every five minutes.
    await sweep(f);
    expect((await paymentsOf(first))[0].debtCents).toBe(905);

    await pricedRead("r2", { priceCents: 5000 });
    f.set.cardFeeCents = 175;
    const second = await buySeat(f, "r2", "two");
    // (5000 - 175) * 0.9 = 4342, less the 905 owed.
    expect(f.asked.transfers.at(-1)).toMatchObject({ amountCents: 3437 });
    expect((await paymentsOf(second))[0]).toMatchObject({ feeCents: 483, transferCents: 3437 });
    // The debt is paid: the next share goes out whole.
    await buySeat(f, "r2", "three");
    expect(f.asked.transfers.at(-1)).toMatchObject({ amountCents: 4342 });
  });

  it("follows a refund made in Stripe's own dashboard", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const orderId = await buySeat(f, "r1", "reader");
    await f.send("charge.refunded", { payment_intent: `pi_${orderId}`, amount_refunded: 400 });
    await sweep(f);
    expect(await orderOf(orderId)).toMatchObject({ status: "paid", refundedCents: 400 });
    expect(f.asked.reversals).toMatchObject([{ amountCents: 362 }]);
    expect((await seatOf("r1", "reader")).status).toBe("active");
    await f.send("charge.refunded", { payment_intent: `pi_${orderId}`, amount_refunded: 1000 });
    await sweep(f);
    expect(await orderOf(orderId)).toMatchObject({ status: "refunded", refundedCents: 1000 });
    expect(f.asked.reversals[1]).toMatchObject({ amountCents: 484 });
    expect((await seatOf("r1", "reader")).status).toBe("ended");
  });

  it("a bank forces ends the seat and takes the leader's share back", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const orderId = await buySeat(f, "r1", "reader");
    await f.send("charge.dispute.created", { id: "dp_1", payment_intent: `pi_${orderId}` });
    expect((await orderOf(orderId)).status).toBe("disputed");
    expect((await seatOf("r1", "reader")).status).toBe("active");
    await f.send("charge.dispute.closed", {
      id: "dp_1",
      payment_intent: `pi_${orderId}`,
      status: "lost",
    });
    expect((await seatOf("r1", "reader")).status).toBe("ended");
    expect((await orderOf(orderId)).status).toBe("refunded");
    await sweep(f);
    // The leader gives the share back, and owes the card fee and Stripe's $15 for the dispute.
    expect(f.asked.reversals).toMatchObject([{ amountCents: 846 }]);
    expect((await paymentsOf(orderId))[0]).toMatchObject({
      disputeFeeCents: 1500,
      debtCents: 1559,
    });

    const won = await buySeat(f, "r1", "other");
    await f.send("charge.dispute.created", { id: "dp_2", payment_intent: `pi_${won}` });
    await f.send("charge.dispute.closed", {
      id: "dp_2",
      payment_intent: `pi_${won}`,
      status: "won",
    });
    expect((await orderOf(won)).status).toBe("paid");
  });
});

describe("a monthly seat", () => {
  /** The seat with its first month paid and its leader's share sent. */
  async function firstMonth(f: Fake) {
    const orderId = await subscribe(f);
    expect(f.asked.sessions[0].line).toMatchObject({ interval: "month" });
    await invoice(f, "in_1", { orderId });
    await sweep(f);
    return orderId;
  }

  it("pays the leader for every month and never turns on Plus", async () => {
    const f = fakeStripe();
    const orderId = await firstMonth(f);
    expect(await orderOf(orderId)).toMatchObject({
      status: "paid",
      stripeSubscriptionId: "sub_seat",
    });
    expect((await seatOf("r1", "reader")).status).toBe("active");
    // Heard of an hour late, it was still paid when Stripe says.
    const paidAt = Math.floor(Date.now() / 1000) - 3600;
    await invoice(f, "in_2", { orderId, status_transitions: { paid_at: paidAt } });
    await sweep(f);
    expect(await paymentsOf(orderId)).toHaveLength(2);
    expect((await paymentsOf(orderId)).map((p) => p.paidAt.getTime())).toContain(paidAt * 1000);
    expect(f.asked.transfers).toHaveLength(2);
    await f.send("customer.subscription.updated", {
      id: "sub_seat",
      customer: "cus_1",
      metadata: { order_id: orderId },
    });
    expect((await profileOf("reader")).subscriptionTier).toBe("free");
  });

  it("is kept while Stripe retries a failed payment and ends when the subscription does", async () => {
    const f = fakeStripe();
    const orderId = await firstMonth(f);
    f.set.subs.set("sub_seat", { status: "past_due" });
    await invoice(f, "in_2", { type: "invoice.payment_failed", orderId });
    expect((await orderOf(orderId)).status).toBe("past_due");
    expect((await seatOf("r1", "reader")).status).toBe("past_due");
    expect(
      (await db().select().from(schema.notifications)).filter((n) => n.type === "payment_problem"),
    ).toHaveLength(1);

    // Their new card pays what the seat owes.
    await db()
      .update(schema.profiles)
      .set({ stripeCustomerId: "cus_1" })
      .where(eq(schema.profiles.id, "reader"));
    const pay = await post(f, "/billing/pay-due", "reader", { amountCents: 799 });
    expect(await json(pay)).toEqual({ paid: 1, owed: 0 });
    expect(f.asked.paidDue).toEqual([["sub_seat"]]);
    f.set.subs.set("sub_seat", { status: "active" });
    await invoice(f, "in_2", { orderId });
    expect((await seatOf("r1", "reader")).status).toBe("active");
    // The leader is shown what came in after a card failed.
    expect(await paymentsRepo.sumOrdersForRead(db(), "r1")).toMatchObject({
      grossCents: 2000,
      recoveredCents: 1000,
    });

    f.set.subs.set("sub_seat", { status: "canceled" });
    await f.send("customer.subscription.deleted", { id: "sub_seat", customer: "cus_1" });
    expect((await orderOf(orderId)).status).toBe(ordersRepo.CANCELED);
    expect((await seatOf("r1", "reader")).status).toBe("ended");
  });

  it("stops at the end of the paid month when its buyer cancels, and at once when the read finishes", async () => {
    const f = fakeStripe();
    const orderId = await firstMonth(f);
    const res = await post(f, `/orders/${orderId}/cancel`, "reader");
    expect(await json<{ order: Record<string, unknown> }>(res)).toMatchObject({
      order: { status: "paid", endsAtPeriodEnd: true },
    });
    expect(f.asked.ended).toEqual([{ id: "sub_seat", when: "period_end" }]);
    expect((await post(f, `/orders/${orderId}/cancel`, "leader")).status).toBe(404);

    // Leaving stops the charges at once and refunds nothing.
    await seatBilling(f.m, () => false).stopSeatBilling("r1", "reader");
    expect(f.asked.ended.at(-1)).toEqual({ id: "sub_seat", when: "now" });
    expect(await ordersDomain.closeReadBilling(f.m, "r1", "finished")).toBe(0);
    expect(f.asked.ended.at(-1)).toEqual({ id: "sub_seat", when: "now" });
    expect(f.asked.refunds).toHaveLength(0);
  });

  it("refunds the month just paid only if no chapter has opened in it", async () => {
    const f = fakeStripe();
    const orderId = await firstMonth(f);
    await datedChapters("r1", 1, 2, Date.now() - DAY);
    // The newest chapter opened before this month was paid for.
    expect((await post(f, `/orders/${orderId}/refund`, "reader")).status).toBe(200);
    expect(f.asked.refunds).toMatchObject([{ amountCents: 1000 }]);
    expect(f.asked.ended).toEqual([{ id: "sub_seat", when: "now" }]);
  });
});
