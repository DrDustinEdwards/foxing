// Classes, a leader's payouts and earnings, and the nightly compare with Stripe.
import { LEADER_MONEY_WORDS } from "@foxing/client/lead";
import { leaderDomain, orderEvents, ordersRepo, schema } from "@foxing/core";
import {
  DISPUTE_FEE_CENTS,
  LEADER_SHARE_PERCENT,
  MIN_PAYOUT_CENTS,
  PAYOUT_AT_LEAST_DAYS,
} from "@foxing/core/billing/config";
import { eq } from "drizzle-orm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import {
  type Fake,
  adult,
  buySeat,
  fakeStripe,
  leaderOf,
  orderOf,
  paymentsOf,
  paid,
  post,
  pricedRead,
  startSeat,
  sweep,
} from "./money";
import Terms from "../app/routes/terms";
import { callApi, seedUser, DAY, db, json, seatOf, wipe } from "./test-api";

/** Stripe says the school's invoice for 30 seats is paid, with this much charged at Stripe; the class then has its seats. */
async function invoicePaid(f: Fake, orderId: string, cents: number) {
  await f.send("invoice.paid", {
    id: `in_${orderId}`,
    amount_paid: cents,
    metadata: { order_id: orderId },
  });
  expect((await orderOf(orderId)).status).toBe("paid");
  const [read] = await db().select().from(schema.clubs).where(eq(schema.clubs.id, "c1"));
  expect(read.seatsPaid).toBe(30);
}

beforeEach(wipe);

describe("a class", () => {
  it("is paid for by its leader, who is not then paid for it", async () => {
    const f = fakeStripe();
    await pricedRead("c1", { priceKind: "group", priceCents: 800 });
    expect((await post(f, "/reads/c1/checkout", "leader")).status).toBe(422);
    const orderId = await startSeat(f, "c1", "leader", { seatCount: 25 });
    expect(f.asked.sessions[0]).toMatchObject({ quantity: 25, line: { amountCents: 800 } });
    expect(await orderOf(orderId)).toMatchObject({
      amountCents: 20000,
      seatCount: 25,
      transfer: "none",
    });
    await paid(f, orderId);
    await paid(f, orderId);
    const [read] = await db().select().from(schema.clubs).where(eq(schema.clubs.id, "c1"));
    expect(read.seatsPaid).toBe(25);
    expect(f.asked.transfers).toHaveLength(0);
  });

  it("can be invoiced to a school, which pays the leader", async () => {
    const f = fakeStripe();
    await pricedRead("c1", { priceKind: "group", priceCents: 800 });
    await adult("reader");
    const invoice = {
      payerName: "Lincoln High",
      payerEmail: "office@lincoln.example",
      payerZip: "78701",
    };
    expect((await post(f, "/reads/c1/checkout", "reader", { seatCount: 5, invoice })).status).toBe(
      403,
    );
    const res = await post(f, "/reads/c1/checkout", "leader", { seatCount: 30, invoice });
    const { url, orderId } = await json<{ url: string; orderId: string }>(res);
    expect(url).toBe("https://stub.stripe/invoice");
    expect(f.asked.invoices).toMatchObject([
      { ...invoice, amountCents: 24000, currency: "usd", daysUntilDue: 30, orderId },
    ]);
    expect(await orderOf(orderId)).toMatchObject({
      status: "pending",
      invoiceRef: `in_${orderId}`,
      transfer: "leader",
      payerName: "Lincoln High",
    });
    // An invoice is not closed by the one-day sweep; a school takes its time.
    await sweep(f, new Date(Date.now() + 5 * DAY));
    expect((await orderOf(orderId)).status).toBe("pending");

    await invoicePaid(f, orderId, 24000);
    await sweep(f);
    // (24000 - 59) * 0.9
    expect(f.asked.transfers).toMatchObject([{ amountCents: 21546 }]);
  });

  it("gets its seats when the school pays by check and the invoice is marked paid at Stripe", async () => {
    const f = fakeStripe();
    await pricedRead("c1", { priceKind: "group", priceCents: 800 });
    const invoice = {
      payerName: "Lincoln High",
      payerEmail: "office@lincoln.example",
      payerZip: "78701",
    };
    const res = await post(f, "/reads/c1/checkout", "leader", { seatCount: 30, invoice });
    const { orderId } = await json<{ orderId: string }>(res);
    f.client.getInvoicePayment = async () => null;
    await invoicePaid(f, orderId, 0);
    // The money never came through Stripe, so nothing is sent from it.
    await sweep(f);
    expect(f.asked.transfers).toHaveLength(0);
  });
});

const SENT = {
  id: "po_1",
  amountCents: 6000,
  status: "paid" as const,
  sentAt: Date.parse("2027-02-12"),
  arrivesAt: Date.parse("2027-02-12"),
};

describe("a leader", () => {
  it("sets up payouts on Stripe's form, once", async () => {
    const f = fakeStripe();
    await seedUser("new");
    expect(await json(await callApi(f.api, "/me/leader", { user: "new" }))).toEqual({
      account: { status: "none", payoutsEnabled: false, country: null, currency: null },
    });
    expect((await post(f, "/me/leader/onboarding", "new")).status).toBe(403);
    expect((await post(f, "/me/leader/dashboard", "new")).status).toBe(404);
    await post(f, "/me/adult", "new");
    f.set.leaderReady = false;
    for (let i = 0; i < 2; i++)
      expect(await json(await post(f, "/me/leader/onboarding", "new"))).toEqual({
        url: "https://stub.stripe/onboarding",
      });
    expect(f.asked.accounts).toEqual([
      { email: "new@example.com", name: "new", idempotencyKey: "leader:new" },
    ]);
    expect(await leaderOf("new")).toMatchObject({
      stripeAccountId: "acct_new",
      status: "incomplete",
    });

    // Back from the form: the page asks, and Stripe is read again.
    f.set.leaderReady = true;
    expect(await json(await callApi(f.api, "/me/leader", { user: "new" }))).toEqual({
      account: { status: "enabled", payoutsEnabled: true, country: "US", currency: "usd" },
    });
    // Stripe later says the account stopped working.
    f.set.leaderReady = false;
    await f.send("account.updated", { id: "acct_new" }, "acct_new");
    expect(await leaderOf("new")).toMatchObject({ status: "restricted", payoutsEnabled: false });
    // Told when it stops, not on every event about an account that is still stopped.
    await f.send("account.updated", { id: "acct_new" }, "acct_new");
    const told = await db().select().from(schema.notifications);
    expect(told.map((n) => [n.userId, n.type])).toEqual([["new", "payout_problem"]]);
    expect(await json(await post(f, "/me/leader/dashboard", "new"))).toEqual({
      url: "https://stub.stripe/dashboard",
    });
  });

  it("sees what a read has earned, and nobody else does", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const kept = await buySeat(f, "r1", "one");
    const back = await buySeat(f, "r1", "two");
    await post(f, `/orders/${back}/refund`, "leader");
    await sweep(f);
    expect((await callApi(f.api, "/reads/r1/earnings", { user: "one" })).status).toBe(403);
    const earned = await json<Record<string, unknown>>(
      await callApi(f.api, "/reads/r1/earnings", { user: "leader" }),
    );
    expect(earned).toMatchObject({
      currency: "usd",
      paidSeats: 1,
      grossCents: 2000,
      cardFeeCents: 118,
      foxingFeeCents: 190,
      refundedCents: 1000,
      unsettledCents: 0,
      // The refunded seat's share, and the card fee Stripe kept of it.
      takenBackCents: 905,
      netCents: 787,
      nextCursor: null,
    });
    expect(earned.orders).toMatchObject([
      { id: back, status: "refunded", buyer: { username: "two" } },
      {
        id: kept,
        status: "paid",
        price: { cents: 1000, kind: "once" },
        seatCount: 1,
        // The leader may give back all of it at any time.
        refundableCents: 1000,
        buyer: { username: "one" },
      },
    ]);
  });

  it("is paid out at most once a month, once enough is waiting", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const now = new Date("2027-02-10T09:00:00Z");
    f.set.balanceCents = 4999;
    expect(await leaderDomain.payLeaders(f.m, now)).toEqual({ paid: 0 });
    f.set.balanceCents = 6000;
    expect(await leaderDomain.payLeaders(f.m, now)).toEqual({ paid: 1 });
    expect(f.asked.payouts).toEqual([
      {
        accountId: "acct_leader",
        amountCents: 6000,
        currency: "usd",
        idempotencyKey: "payout:acct_leader:2027-02:6000",
      },
    ]);
    f.set.payoutList = [SENT];
    expect(await leaderDomain.payLeaders(f.m, new Date("2027-02-20T09:00:00Z"))).toEqual({
      paid: 0,
    });
    expect(await leaderDomain.payLeaders(f.m, new Date("2027-03-01T09:00:00Z"))).toEqual({
      paid: 1,
    });
    expect(
      await json(await callApi(f.api, "/me/leader/payouts", { user: "leader" })),
    ).toMatchObject({ currency: "usd", balanceCents: 6000, payouts: [{ id: "po_1" }] });
  });

  it("is told the share, the payout minimum, and the dispute fee that the money code uses", () => {
    const dollars = (cents: number) => "$" + cents / 100;
    expect(LEADER_MONEY_WORDS.keeps).toContain("keep " + LEADER_SHARE_PERCENT + "%");
    expect(LEADER_MONEY_WORDS.paidOut).toContain(dollars(MIN_PAYOUT_CENTS) + " or more");
    expect(LEADER_MONEY_WORDS.givenBack).toContain(dollars(DISPUTE_FEE_CENTS) + " more");
  });

  it("is promised in the terms what the money code does; a change there needs 30 days' notice first", () => {
    const router = createMemoryRouter([{ id: "root", path: "/", Component: Terms }]);
    const text = renderToStaticMarkup(createElement(RouterProvider, { router }))
      .replaceAll("&#x27;", "'")
      .replaceAll(/<[^>]+>/g, "")
      .replaceAll(/\s+/g, " ");
    for (const promise of [
      "You get 90% of what is left and Foxing keeps 10%.",
      "can change the 90% share",
      "when you are owed $50 or more",
      "the bank's $15 dispute fee",
      "in full for seven days after each payment, if you",
      "A monthly seat in a read with dated chapters: the month just paid, if no chapter has opened since you paid.",
      "opens, a seat paid for once gets back the share for the chapters that had not opened.",
      "your money back within seven days if",
      "all your money back if you have finished no more than one chapter. After that you get back the share for the chapters you had not finished.",
      "within 30 days of your payment",
      "starts with a seven-day free trial",
    ])
      expect(text).toContain(promise);
    expect(PAYOUT_AT_LEAST_DAYS).toBe(365); // "paid at least once a year"
  });

  it("is paid less than the minimum once a year has passed with no payout", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    f.set.balanceCents = 1200;
    f.set.payoutList = [SENT];
    expect(await leaderDomain.payLeaders(f.m, new Date("2028-02-11T09:00:00Z"))).toEqual({
      paid: 0,
    });
    expect(await leaderDomain.payLeaders(f.m, new Date("2028-02-12T09:00:00Z"))).toEqual({
      paid: 1,
    });
    expect(f.asked.payouts).toMatchObject([{ amountCents: 1200 }]);
    // Nothing waiting is nothing to pay.
    f.set.balanceCents = 0;
    expect(await leaderDomain.payLeaders(f.m, new Date("2029-03-12T09:00:00Z"))).toEqual({
      paid: 0,
    });
  });

  it("is never paid out a share that is owed back to a refunded buyer", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const orderId = await buySeat(f, "r1", "reader");
    // Refunded the next day: the share is in the leader's Stripe balance but not yet available, so Stripe will not take it back.
    f.set.refuseReversal = true;
    f.set.pendingCents = 846;
    await post(f, `/orders/${orderId}/refund`, "leader");
    await sweep(f);
    // The share is not written off as a debt: the money is still there to take. The card fee was never theirs to take back.
    expect((await paymentsOf(orderId))[0]).toMatchObject({ reversedCents: 0, debtCents: 59 });

    // The share becomes available with the rest of the leader's money. The payout leaves it where it is.
    f.set.pendingCents = 0;
    f.set.balanceCents = 5800;
    const now = new Date("2027-02-10T09:00:00Z");
    expect(await leaderDomain.payLeaders(f.m, now)).toEqual({ paid: 0 });
    f.set.balanceCents = 6000;
    expect(await leaderDomain.payLeaders(f.m, now)).toEqual({ paid: 1 });
    expect(f.asked.payouts).toMatchObject([{ amountCents: 5154 }]);

    // And the job takes it back as soon as Stripe lets it.
    f.set.refuseReversal = false;
    await sweep(f);
    expect(f.asked.reversals).toMatchObject([{ transferId: "tr_1", amountCents: 846 }]);
    expect((await paymentsOf(orderId))[0]).toMatchObject({ reversedCents: 846, debtCents: 59 });
    f.set.balanceCents = 5600;
    expect(await leaderDomain.payLeaders(f.m, new Date("2027-03-10T09:00:00Z"))).toEqual({
      paid: 1,
    });
    expect(f.asked.payouts.at(-1)).toMatchObject({ amountCents: 5600 });
  });
});

describe("the nightly compare", () => {
  it("corrects what a missed event left wrong", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const orderId = await buySeat(f, "r1", "reader");
    await pricedRead("r2", { priceKind: "monthly" });
    await db().insert(schema.orders).values({
      id: "o_monthly",
      userId: "reader",
      kind: "seat",
      clubId: "r2",
      priceKind: "monthly",
      amountCents: 1000,
      currency: "usd",
      status: "paid",
      stripeSubscriptionId: "sub_gone",
    });
    await db().insert(schema.clubMembers).values({ clubId: "r2", userId: "reader" });
    expect(await orderEvents.compareWithStripe(f.m)).toMatchObject({ corrected: 0 });

    // Stripe refunded the seat and ended the subscription, and neither event arrived.
    f.set.refunded.set(`pi_${orderId}`, 1000);
    f.set.subs.set("sub_gone", { status: "canceled" });
    expect(await orderEvents.compareWithStripe(f.m)).toMatchObject({ corrected: 2 });
    expect(await orderOf(orderId)).toMatchObject({ status: "refunded", refundedCents: 1000 });
    expect((await seatOf("r1", "reader")).status).toBe("ended");
    await sweep(f);
    expect(f.asked.reversals).toMatchObject([{ amountCents: 846 }]);
    expect((await orderOf("o_monthly")).status).toBe(ordersRepo.CANCELED);
    expect((await seatOf("r2", "reader")).status).toBe("ended");
    expect(await orderEvents.compareWithStripe(f.m)).toMatchObject({ corrected: 0 });
  });

  it("goes on past a row Stripe cannot read, and sees a leader's account Stripe has stopped", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    const lost = await buySeat(f, "r1", "one");
    const kept = await buySeat(f, "r1", "two");
    const read = f.client.getPayment;
    f.client.getPayment = async (intent) => {
      if (intent === `pi_${lost}`) throw new Error("No such payment");
      return read(intent);
    };
    f.set.refunded.set(`pi_${kept}`, 1000);
    f.set.leaderReady = false;
    expect(await orderEvents.compareWithStripe(f.m)).toMatchObject({ corrected: 1 });
    expect((await orderOf(kept)).status).toBe("refunded");
    expect(await leaderOf("leader")).toMatchObject({ status: "restricted" });
  });
});
