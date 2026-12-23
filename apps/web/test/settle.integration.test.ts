// After a payment: the leader's share is sent once and taken back once, whatever is retried, run twice or fails on the way, and a
// payment that bought nothing goes back.
import {
  billing,
  leaderDomain,
  orderEvents,
  ordersDomain,
  ordersRepo,
  paymentsRepo,
  schema,
} from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  type Fake,
  adult,
  buySeat,
  fakeStripe,
  orderOf,
  paid,
  paymentsOf,
  post,
  datedChapters,
  pricedRead,
  startSeat,
  sweep,
  sweepTogether,
} from "./money";
import { DAY, db, seatOf, wipe } from "./test-api";

/** A paid order whose share has not been sent yet. */
async function pay(f: Fake, readId: string, user: string) {
  await adult(user);
  const orderId = await startSeat(f, readId, user);
  await paid(f, orderId);
  return orderId;
}

/** A reader's monthly seat in r1, its checkout paid. */
async function subscribe(f: Fake) {
  await pricedRead("r1", { priceKind: "monthly" });
  await adult("reader");
  const orderId = await startSeat(f, "r1", "reader");
  await paid(f, orderId, { subscription: "sub_seat", payment_intent: null });
  return orderId;
}

/** One month's invoice of that seat, as Stripe's event carries it. */
const month = (id: string) => ({
  id,
  customer: "cus_1",
  amount_paid: 1000,
  parent: { type: "subscription_details", subscription_details: { subscription: "sub_seat" } },
});

/** The leader owes the 846 share of one refunded seat, which Stripe would not take back, and the 59 its card cost. */
async function indebt(f: Fake) {
  const first = await buySeat(f, "r1", "one");
  f.set.refuseReversal = true;
  await post(f, `/orders/${first}/refund`, "leader");
  await sweep(f);
  f.set.refuseReversal = false;
  expect((await paymentsOf(first))[0].debtCents).toBe(905);
}

/** Stripe says this much of the order's payment has been refunded. */
const refundedTo = (f: Fake, orderId: string, cents: number) =>
  f.send("charge.refunded", { payment_intent: `pi_${orderId}`, amount_refunded: cents });

beforeEach(wipe);

describe("a leader's share", () => {
  it("is sent once when the job runs twice at the same moment", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const orderId = await pay(f, "r1", "reader");
    await sweepTogether(f);
    expect(f.asked.transfers).toHaveLength(1);
    // The order's fees are its payments' fees, however often they are written.
    expect(await orderOf(orderId)).toMatchObject({ cardFeeCents: 59, feeCents: 95 });
  });

  it("is not sent for a payment given back before the job ran, and its leader owes the card fee all the same", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const orderId = await pay(f, "r1", "reader");
    await post(f, `/orders/${orderId}/refund`, "leader");
    await sweep(f);
    expect(f.asked.transfers).toHaveLength(0);
    expect(f.asked.reversals).toHaveLength(0);
    // The 846 that would have been theirs was never sent; the 59 the card cost is what they owe.
    expect((await paymentsOf(orderId))[0]).toMatchObject({ transferCents: 0, debtCents: 905 });
    const next = await buySeat(f, "r1", "two");
    expect((await paymentsOf(next))[0].transferCents).toBe(846 - 59);
  });

  it("has a debt kept from it once, when two payments are settled together", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await indebt(f);
    const two = await pay(f, "r1", "two");
    const three = await pay(f, "r1", "three");
    await sweepTogether(f);
    const sent = [(await paymentsOf(two))[0], (await paymentsOf(three))[0]].map(
      (p) => p.transferCents,
    );
    // One share went to the debt and the other paid the last 59 of it: 905 kept, once.
    expect(sent.sort()).toEqual([0, 787]);
    expect(f.asked.transfers.map((t) => t.amountCents)).toEqual([846, 787]);
  });

  it("kept for a debt is owed again when its own payment is refunded", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await indebt(f);
    const second = await buySeat(f, "r1", "two");
    expect((await paymentsOf(second))[0]).toMatchObject({
      transferCents: 0,
      stripeTransferId: null,
    });
    await post(f, `/orders/${second}/refund`, "leader");
    await sweep(f);
    // Nothing was sent, so there is nothing to ask Stripe for: the share is owed.
    expect(f.asked.reversals).toHaveLength(0);
    expect((await paymentsOf(second))[0]).toMatchObject({ reversedCents: 0, debtCents: 905 });
    // 964 is owed now: the 59 left of the first debt and all of the second.
    const third = await buySeat(f, "r1", "three");
    expect((await paymentsOf(third))[0].transferCents).toBe(0);
    const fourth = await buySeat(f, "r1", "four");
    expect((await paymentsOf(fourth))[0].transferCents).toBe(728);
  });

  it("is not taken back twice when Stripe took it and Foxing never wrote it down", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const orderId = await buySeat(f, "r1", "reader");
    await refundedTo(f, orderId, 400);
    // Stripe took the 362 back, and the job stopped before saying so.
    f.set.reversed.set("tr_1", 362);
    await sweep(f);
    expect(f.asked.reversals).toHaveLength(0);
    expect((await paymentsOf(orderId))[0].reversedCents).toBe(362);
    // The rest of the refund takes only the rest of the share.
    await refundedTo(f, orderId, 1000);
    await sweepTogether(f);
    expect(f.asked.reversals).toMatchObject([{ transferId: "tr_1", amountCents: 484 }]);
    expect((await paymentsOf(orderId))[0]).toMatchObject({ reversedCents: 846, debtCents: 59 });
  });

  it("stays with whoever led the read when it was paid", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const before = await pay(f, "r1", "one");
    // The read is handed over before the job has run.
    await pricedRead("other", {}, "new");
    await db().update(schema.clubs).set({ creatorId: "new" }).where(eq(schema.clubs.id, "r1"));
    await sweep(f);
    expect(f.asked.transfers).toMatchObject([{ accountId: "acct_leader", orderId: before }]);
    f.set.refuseReversal = true;
    // The old leader would bear the refund, so the new one cannot give it.
    expect((await post(f, `/orders/${before}/refund`, "new")).status).toBe(409);
    await refundedTo(f, before, 1000);
    await sweep(f);
    expect((await paymentsOf(before))[0]).toMatchObject({ leaderId: "leader", debtCents: 905 });
    // The debt is the old leader's: the new leader's first share goes out whole.
    await buySeat(f, "r1", "two");
    expect(f.asked.transfers.at(-1)).toMatchObject({ accountId: "acct_new", amountCents: 846 });
  });

  it("waits for a leader Stripe has stopped, and holds nobody else up", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await pricedRead("r2", {}, "new");
    const waiting = await pay(f, "r1", "one");
    await db()
      .update(schema.leaderAccounts)
      .set({ status: "restricted" })
      .where(eq(schema.leaderAccounts.userId, "leader"));
    const broken = await pay(f, "r2", "two");
    const fine = await pay(f, "r2", "three");
    // And one payment Stripe cannot read at all.
    const read = f.client.getPayment;
    f.client.getPayment = async (intent) => {
      if (intent === `pi_${broken}`) throw new Error("No such payment");
      return read(intent);
    };
    await sweep(f);
    expect(f.asked.transfers).toMatchObject([{ accountId: "acct_new", orderId: fine }]);
    expect((await paymentsOf(waiting))[0]).toMatchObject({ transferCents: null, settledAt: null });

    await db().update(schema.leaderAccounts).set({ status: "enabled" });
    f.client.getPayment = read;
    await sweep(f);
    expect(f.asked.transfers).toHaveLength(3);
  });
});

describe("a payment that bought nothing", () => {
  const monthly = (f: Fake, orderId: string) =>
    f.send("invoice.paid", {
      id: "in_1",
      customer: "cus_1",
      amount_paid: 1000,
      parent: {
        type: "subscription_details",
        subscription_details: { subscription: "sub_seat", metadata: { order_id: orderId } },
      },
    });

  it("goes back, and its subscription stops, when the checkout had already been closed", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceKind: "monthly" });
    await adult("reader");
    const orderId = await startSeat(f, "r1", "reader");
    await db().update(schema.orders).set({ status: "expired" });
    await db().update(schema.clubMembers).set({ status: "left" });
    await paid(f, orderId, { subscription: "sub_seat", payment_intent: null });
    await monthly(f, orderId);
    expect((await seatOf("r1", "reader")).status).toBe("left");
    expect(await db().select().from(schema.notifications)).toHaveLength(0);
    await sweep(f);
    await sweep(f);
    expect(f.asked.ended).toContainEqual({ id: "sub_seat", when: "now" });
    expect(f.asked.refunds).toMatchObject([{ paymentIntentId: "pi_in_1", amountCents: 1000 }]);
    expect(await orderOf(orderId)).toMatchObject({ status: "refunded", refundedCents: 1000 });
    expect(f.asked.transfers).toHaveLength(0);
    // It bought nothing, so it is no leader's: they owe no part of the card fee.
    expect((await paymentsOf(orderId))[0]).toMatchObject({ leaderId: null, debtCents: 0 });
  });

  it("is written as Stripe has it when Stripe will not refund it again", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const gone = await pay(f, "r1", "one");
    const stuck = await pay(f, "r1", "two");
    await db().update(schema.orders).set({ status: "expired" });
    f.set.refuseRefund = true;
    // The first was refunded at Stripe already; the second Stripe will not refund at all.
    f.set.refunded.set(`pi_${gone}`, 1000);
    await sweep(f);
    expect(await orderOf(gone)).toMatchObject({ status: "refunded", refundedCents: 1000 });
    expect(await orderOf(stuck)).toMatchObject({ status: "expired", refundedCents: 0 });
    expect(f.asked.refunds).toHaveLength(0);
    // Money waiting to go back to its buyer is never shared with the leader.
    await sweep(f);
    expect(f.asked.transfers).toHaveLength(0);
  });

  it("is not what a reader removed after paying gets: they get the rule's share, once", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await datedChapters("r1", 3, 1);
    const orderId = await buySeat(f, "r1", "reader");
    expect(await ordersDomain.refundSeat(f.m, "r1", "reader")).toBe(250);
    await db().update(schema.clubMembers).set({ status: "banned" });
    await sweep(f);
    await sweep(f);
    expect(f.asked.refunds).toMatchObject([{ amountCents: 250 }]);
    expect(await orderOf(orderId)).toMatchObject({ status: "paid", refundedCents: 250 });
  });
});

describe("a refund asked for twice", () => {
  it("stops a monthly seat on the second ask when the first could only give the money back", async () => {
    const f = fakeStripe();
    const orderId = await subscribe(f);
    await f.send("invoice.paid", {
      id: "in_1",
      amount_paid: 1000,
      parent: {
        type: "subscription_details",
        subscription_details: { subscription: "sub_seat", metadata: { order_id: orderId } },
      },
    });
    const end = f.client.endSubscription;
    f.client.endSubscription = async () => {
      throw new Error("Stripe is down");
    };
    expect((await post(f, `/orders/${orderId}/refund`, "reader")).status).toBe(500);
    // The money went back first, so a subscription that could not be stopped never leaves the buyer charged and unrefunded.
    expect(f.asked.refunds).toMatchObject([{ amountCents: 1000 }]);
    f.client.endSubscription = end;
    await post(f, `/orders/${orderId}/refund`, "reader");
    expect(f.asked.ended).toEqual([{ id: "sub_seat", when: "now" }]);
    expect(f.asked.refunds).toHaveLength(1);
  });

  it("at the same moment by the buyer and the leader goes back once", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const orderId = await buySeat(f, "r1", "reader");
    await Promise.all([
      post(f, `/orders/${orderId}/refund`, "leader"),
      post(f, `/orders/${orderId}/refund`, "reader"),
    ]);
    const [payment] = await paymentsOf(orderId);
    // Both asks carry the same key (the payment, the total after the refund, the amount), so Stripe makes one refund.
    expect(f.asked.refunds).toEqual([
      {
        paymentIntentId: `pi_${orderId}`,
        amountCents: 1000,
        idempotencyKey: `refund:${payment.id}:1000:1000`,
      },
    ]);
    expect(await orderOf(orderId)).toMatchObject({ status: "refunded", refundedCents: 1000 });
    expect((await post(f, `/orders/${orderId}/refund`, "leader")).status).toBe(409);
  });
});

describe("a monthly seat whose card keeps failing", () => {
  it("keeps its seat for 27 days, is then ended at Stripe, and its later events never end the seat bought again", async () => {
    const f = fakeStripe();
    const old = await subscribe(f);
    await f.send("invoice.paid", month("in_1"));
    const changed = () =>
      f.send("customer.subscription.updated", { id: "sub_seat", customer: "cus_1" });
    // The next month's charge failed and Stripe has stopped trying: the month it was for began today.
    const failing = {
      status: "unpaid",
      currentPeriodEnd: Math.floor(Date.now() / 1000) + 30 * 86400,
    };
    f.set.subs.set("sub_seat", failing);
    await changed();
    expect(await orderOf(old)).toMatchObject({ status: "past_due" });
    expect((await seatOf("r1", "reader")).status).toBe("past_due");
    await sweep(f, new Date(Date.now() + 26 * DAY));
    expect(f.asked.ended).toEqual([]);
    // Before a second month would be charged, it is over.
    await sweep(f, new Date(Date.now() + 27 * DAY + 60_000));
    expect(f.asked.ended).toEqual([{ id: "sub_seat", when: "now" }]);
    expect(await orderOf(old)).toMatchObject({ status: ordersRepo.CANCELED });
    expect((await seatOf("r1", "reader")).status).toBe("ended");

    const again = await startSeat(f, "r1", "reader");
    await paid(f, again, { subscription: "sub_again", payment_intent: null });
    expect((await seatOf("r1", "reader")).status).toBe("active");
    f.set.subs.set("sub_seat", { status: "canceled" });
    await changed();
    expect(await orderOf(again)).toMatchObject({ status: "paid" });
    expect((await seatOf("r1", "reader")).status).toBe("active");

    // The old subscription's last invoice, paid after all, buys nothing: it goes straight back and no share is sent for it.
    const transfers = f.asked.transfers.length;
    const payments = (await paymentsOf(old)).length;
    await f.send("invoice.paid", {
      id: "in_late",
      customer: "cus_1",
      amount_paid: 1000,
      parent: { type: "subscription_details", subscription_details: { subscription: "sub_seat" } },
    });
    await sweep(f);
    expect(f.asked.refunds.at(-1)).toMatchObject({
      paymentIntentId: "pi_in_late",
      amountCents: 1000,
    });
    expect(await paymentsOf(old)).toHaveLength(payments);
    expect(f.asked.transfers).toHaveLength(transfers);
  });

  it("is left alone when the card has paid since, whatever Foxing last heard", async () => {
    const f = fakeStripe();
    const orderId = await subscribe(f);
    await f.send("invoice.paid", month("in_1"));
    f.set.subs.set("sub_seat", {
      status: "past_due",
      currentPeriodEnd: Math.floor(Date.now() / 1000),
    });
    await f.send("customer.subscription.updated", { id: "sub_seat", customer: "cus_1" });
    // The retry went through, and its event never arrived.
    f.set.subs.set("sub_seat", { status: "active" });
    await sweep(f, new Date(Date.now() + DAY));
    expect(f.asked.ended).toEqual([]);
    expect(await orderOf(orderId)).toMatchObject({ status: "paid" });
    expect((await seatOf("r1", "reader")).status).toBe("active");
  });
});

describe("a payment a bank is disputing", () => {
  it("is not shared with the leader until the bank decides for Foxing", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceCents: 3000 });
    const orderId = await pay(f, "r1", "reader");
    const dispute = { id: "dp_1", payment_intent: `pi_${orderId}`, amount: 3000 };
    await f.send("charge.dispute.created", { ...dispute, status: "needs_response" });
    expect((await paymentsOf(orderId))[0].disputedCents).toBe(3000);
    await sweep(f);
    expect(f.asked.transfers).toEqual([]);
    // Worth contesting: it is not given up.
    expect(f.asked.disputesClosed).toEqual([]);
    await f.send("charge.dispute.closed", { ...dispute, status: "won" });
    expect((await paymentsOf(orderId))[0].disputedCents).toBeNull();
    await sweep(f);
    expect(f.asked.transfers).toHaveLength(1);
  });

  it("waits for its payment when Stripe sends it first", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceCents: 3000 });
    await adult("reader");
    const orderId = await startSeat(f, "r1", "reader");
    const dispute = { id: "dp_1", payment_intent: `pi_${orderId}`, amount: 3000 };
    const early = f.send("charge.dispute.created", { ...dispute, status: "needs_response" });
    // Refused, so that Stripe sends it again.
    await expect(early).rejects.toThrow(/before its payment/);
    await paid(f, orderId);
    await f.send("charge.dispute.created", { ...dispute, status: "needs_response" });
    expect((await paymentsOf(orderId))[0].disputedCents).toBe(3000);
  });

  it("has its share held back from the leader's payout when it was already sent", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceCents: 3000 });
    const orderId = await buySeat(f, "r1", "reader");
    const [payment] = await paymentsOf(orderId);
    const share = payment.amountCents - payment.cardFeeCents - payment.feeCents;
    expect(await paymentsRepo.sumAwaitingReversal(db(), "leader")).toBe(0);
    const dispute = { id: "dp_1", payment_intent: `pi_${orderId}`, amount: 3000 };
    await f.send("charge.dispute.created", { ...dispute, status: "needs_response" });
    // The share, and the card fee the leader would bear.
    const whole = share + payment.cardFeeCents;
    expect(await paymentsRepo.sumAwaitingReversal(db(), "leader")).toBe(whole);
    // The bank takes back half: the leader owes half of that and Stripe's $15 for the dispute, and the seat stays.
    await f.send("charge.dispute.closed", { ...dispute, amount: 1500, status: "lost" });
    expect(await orderOf(orderId)).toMatchObject({ status: "paid", refundedCents: 1500 });
    expect((await seatOf("r1", "reader")).status).toBe("active");
    await sweep(f);
    const owed = Math.ceil(whole / 2) + 1500;
    expect(f.asked.reversals).toMatchObject([{ amountCents: share }]);
    expect((await paymentsOf(orderId))[0].debtCents).toBe(owed - share);
    expect(await paymentsRepo.sumAwaitingReversal(db(), "leader")).toBe(0);
    // A second dispute of the same payment, lost too, costs its own fee.
    const second = { id: "dp_2", payment_intent: `pi_${orderId}`, amount: 500 };
    await f.send("charge.dispute.created", { ...second, status: "needs_response" });
    await f.send("charge.dispute.closed", { ...second, status: "lost" });
    expect((await paymentsOf(orderId))[0].disputeFeeCents).toBe(3000);
  });

  it("is given back at once when it is small: refunded while the bank only asks, accepted once it is a dispute", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const asked = await buySeat(f, "r1", "reader");
    await f.send("charge.dispute.created", {
      id: "dp_1",
      payment_intent: `pi_${asked}`,
      amount: 1000,
      status: "warning_needs_response",
      is_charge_refundable: true,
    });
    expect(f.asked.refunds).toMatchObject([{ paymentIntentId: `pi_${asked}`, amountCents: 1000 }]);
    expect(f.asked.disputesClosed).toEqual([]);

    const disputed = await buySeat(f, "r1", "other");
    await f.send("charge.dispute.created", {
      id: "dp_2",
      payment_intent: `pi_${disputed}`,
      amount: 1000,
      status: "needs_response",
    });
    expect(f.asked.disputesClosed).toEqual(["dp_2"]);
    expect(f.asked.refunds).toHaveLength(1);
  });

  it("gives back only what is asked, once, however often the bank's question is delivered", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceCents: 3000 });
    const orderId = await buySeat(f, "r1", "reader");
    const inquiry = {
      id: "dp_1",
      payment_intent: `pi_${orderId}`,
      amount: 1000,
      status: "warning_needs_response",
      is_charge_refundable: true,
    };
    await f.send("charge.dispute.created", inquiry);
    await f.send("charge.dispute.created", inquiry);
    expect(f.asked.refunds).toMatchObject([{ amountCents: 1000 }]);
    // Written down by the refund's own code, without waiting for Stripe's event.
    expect(await orderOf(orderId)).toMatchObject({ status: "paid", refundedCents: 1000 });
    expect((await seatOf("r1", "reader")).status).toBe("active");
  });

  it("is not marked by an opening that arrives after its end", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceCents: 3000 });
    const won = await pay(f, "r1", "reader");
    const dispute = { id: "dp_1", payment_intent: `pi_${won}`, amount: 3000 };
    await f.send("charge.dispute.closed", { ...dispute, status: "won" });
    await f.send("charge.dispute.created", { ...dispute, status: "needs_response" });
    expect(await orderOf(won)).toMatchObject({ status: "paid" });
    expect((await paymentsOf(won))[0].disputedCents).toBeNull();
    await sweep(f);
    expect(f.asked.transfers).toHaveLength(1);

    const lost = await pay(f, "r1", "other");
    const second = { id: "dp_2", payment_intent: `pi_${lost}`, amount: 3000 };
    await f.send("charge.dispute.closed", { ...second, status: "lost" });
    await f.send("charge.dispute.created", { ...second, status: "needs_response" });
    await f.send("charge.dispute.closed", { ...second, status: "lost" });
    expect(await orderOf(lost)).toMatchObject({ status: "refunded", refundedCents: 3000 });
    // Heard twice, its fee is the leader's once.
    expect((await paymentsOf(lost))[0]).toMatchObject({
      disputedCents: null,
      disputeFeeCents: 1500,
    });
    // A new dispute of the first payment is a new matter.
    await f.send("charge.dispute.created", { ...dispute, id: "dp_3", status: "needs_response" });
    expect(await orderOf(won)).toMatchObject({ status: "disputed" });
  });

  it("won after its monthly seat ended leaves the seat ended", async () => {
    const f = fakeStripe();
    const orderId = await subscribe(f);
    await f.send("invoice.paid", month("in_1"));
    const dispute = { id: "dp_1", payment_intent: "pi_in_1", amount: 3000 };
    await f.send("charge.dispute.created", { ...dispute, status: "needs_response" });
    // The month ran out while the bank was deciding.
    f.set.subs.set("sub_seat", { status: "canceled" });
    await f.send("customer.subscription.deleted", { id: "sub_seat", customer: "cus_1" });
    expect(await orderOf(orderId)).toMatchObject({ status: ordersRepo.CANCELED });
    expect((await seatOf("r1", "reader")).status).toBe("ended");
    await f.send("charge.dispute.closed", { ...dispute, status: "won" });
    expect(await orderOf(orderId)).toMatchObject({ status: ordersRepo.CANCELED });
    expect((await paymentsOf(orderId))[0].disputedCents).toBeNull();
  });

  it("ends a monthly seat and its subscription when the bank gives the month back", async () => {
    const f = fakeStripe();
    const orderId = await subscribe(f);
    await f.send("invoice.paid", month("in_1"));
    const dispute = { id: "dp_1", payment_intent: "pi_in_1", amount: 1000 };
    await f.send("charge.dispute.created", { ...dispute, status: "needs_response" });
    // No more months are charged while the bank decides; the seat is kept.
    expect(f.asked.ended).toEqual([{ id: "sub_seat", when: "period_end" }]);
    expect((await seatOf("r1", "reader")).status).toBe("active");
    await f.send("charge.dispute.closed", { ...dispute, status: "lost" });
    expect(f.asked.ended[1]).toEqual({ id: "sub_seat", when: "now" });
    expect(await orderOf(orderId)).toMatchObject({ status: "refunded", refundedCents: 1000 });
    expect((await seatOf("r1", "reader")).status).toBe("ended");
  });

  it("is refunded before it comes when the bank warns of fraud on a small payment, and its subscription ends", async () => {
    const f = fakeStripe();
    const orderId = await subscribe(f);
    await f.send("invoice.paid", month("in_1"));
    const warning = { id: "issfr_1", payment_intent: "pi_in_1", actionable: true };
    await f.send("radar.early_fraud_warning.created", { ...warning, actionable: false });
    expect(f.asked.refunds).toEqual([]);
    await f.send("radar.early_fraud_warning.created", warning);
    expect(f.asked.ended).toEqual([{ id: "sub_seat", when: "now" }]);
    expect(f.asked.refunds).toMatchObject([{ paymentIntentId: "pi_in_1", amountCents: 1000 }]);
    expect((await orderOf(orderId)).stripeSubscriptionId).toBe("sub_seat");

    // Stripe will not refund what a bank already holds: that is not a failure to try again for ever.
    const held = await buySeat(f, "r1", "third");
    f.set.refuseRefund = true;
    await f.send("radar.early_fraud_warning.created", { ...warning, payment_intent: `pi_${held}` });
    f.set.refuseRefund = false;
    expect(await orderOf(held)).toMatchObject({ status: "paid", refundedCents: 0 });

    // A large one is left for a person: Stripe's own rules may already be handling it.
    await pricedRead("r2", { priceCents: 3000 });
    const big = await buySeat(f, "r2", "other");
    await f.send("radar.early_fraud_warning.created", { ...warning, payment_intent: `pi_${big}` });
    expect(f.asked.refunds).toHaveLength(1);
  });
});

describe("two runs of the job five minutes apart, the first still working", () => {
  it("take a refunded share back once", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const orderId = await buySeat(f, "r1", "reader");
    await post(f, `/orders/${orderId}/refund`, "leader");
    // The first run began before the hour and reaches the payment as the second begins after it.
    const late = new Date("2027-03-01T10:01:00Z");
    const times = [new Date("2027-03-01T09:56:00Z"), late];
    await Promise.all([
      orderEvents.sweepPayments(f.m, () => times.shift() ?? late),
      orderEvents.sweepPayments(f.m, () => late),
    ]);
    expect(f.asked.reversals).toMatchObject([{ transferId: "tr_1", amountCents: 846 }]);
    expect((await paymentsOf(orderId))[0]).toMatchObject({ reversedCents: 846, debtCents: 59 });
  });
});

describe("a refunded share the leader's balance covers only in part", () => {
  it("becomes a debt for the part that is gone, and the rest is held and taken back", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const orderId = await buySeat(f, "r1", "reader");
    f.set.refuseReversal = true;
    f.set.balanceCents = 300;
    f.set.pendingCents = 200;
    await post(f, `/orders/${orderId}/refund`, "leader");
    await sweep(f);
    expect((await paymentsOf(orderId))[0]).toMatchObject({ reversedCents: 0, debtCents: 405 });
    await sweep(f);
    expect((await paymentsOf(orderId))[0]).toMatchObject({ reversedCents: 0, debtCents: 405 });
    // What is still in the leader's balance is never paid out to them.
    f.set.balanceCents = 6400;
    f.set.pendingCents = 0;
    expect(await leaderDomain.payLeaders(f.m, new Date("2027-02-10T09:00:00Z"))).toEqual({
      paid: 1,
    });
    expect(f.asked.payouts).toMatchObject([{ amountCents: 5900 }]);
    f.set.balanceCents = 500;
    await sweep(f);
    expect(f.asked.reversals).toMatchObject([{ transferId: "tr_1", amountCents: 500 }]);
    expect((await paymentsOf(orderId))[0]).toMatchObject({ reversedCents: 500, debtCents: 405 });
  });
});

describe("a read priced in another currency", () => {
  it("is not sold", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { currency: "eur" });
    await adult("reader");
    expect((await post(f, "/reads/r1/checkout", "reader")).status).toBe(409);
  });
});

describe("a class's order", () => {
  it("is given back only when its read is canceled, never to its leader on request", async () => {
    const f = fakeStripe();
    await pricedRead("c1", { priceKind: "group", priceCents: 800 });
    const orderId = await startSeat(f, "c1", "leader", { seatCount: 25 });
    await paid(f, orderId);
    expect((await post(f, `/orders/${orderId}/refund`, "leader")).status).toBe(409);
    expect(f.asked.refunds).toHaveLength(0);
    expect(await ordersDomain.closeReadBilling(f.m, "c1", "canceled")).toBe(1);
    expect(f.asked.refunds).toMatchObject([{ amountCents: 20000 }]);
  });

  it("has one unpaid invoice per payer, canceled at Stripe with the read", async () => {
    const f = fakeStripe();
    await pricedRead("c1", { priceKind: "group", priceCents: 800 });
    const body = {
      seatCount: 30,
      invoice: {
        payerName: "Lincoln High",
        payerEmail: "office@lincoln.example",
        payerZip: "78701",
      },
    };
    expect((await post(f, "/reads/c1/checkout", "leader", body)).status).toBe(200);
    const again = { ...body, invoice: { ...body.invoice, payerEmail: "Office@Lincoln.example" } };
    expect((await post(f, "/reads/c1/checkout", "leader", again)).status).toBe(409);
    expect(f.asked.invoices).toHaveLength(1);
    const [order] = await db().select().from(schema.orders);
    await ordersDomain.closeReadBilling(f.m, "c1", "canceled");
    expect(f.asked.voided).toEqual([`in_${order.id}`]);
    expect((await orderOf(order.id)).status).toBe("expired");

    // Stripe's plain no closes the order; a fault at Stripe leaves it open, since the invoice may have been sent.
    f.set.invoiceError = new billing.StripeError(400, "email_invalid", "POST customers");
    expect((await post(f, "/reads/c1/checkout", "leader", body)).status).toBe(500);
    expect(
      (await db().select().from(schema.orders)).filter((o) => o.status === "pending"),
    ).toHaveLength(0);
  });
});
