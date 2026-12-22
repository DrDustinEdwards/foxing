// Classes, a leader's payouts and earnings, and the nightly compare with Stripe.
import { leaderDomain, orderEvents, ordersRepo, schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  DAY,
  adult,
  buySeat,
  db,
  fakeStripe,
  json,
  leaderOf,
  orderOf,
  paid,
  post,
  seatOf,
  seedRead,
  startSeat,
  sweep,
} from "./money";
import { callApi, seedUser } from "./test-api";

describe("a class", () => {
  it("is paid for by its leader, who is not then paid for it", async () => {
    const f = fakeStripe();
    await seedRead("c1", { priceKind: "group", priceCents: 800 });
    await adult("reader");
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
    await seedRead("c1", { priceKind: "group", priceCents: 800 });
    await adult("reader");
    const invoice = { payerName: "Lincoln High", payerEmail: "office@lincoln.example" };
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
    await orderEvents.sweepPayments(f.m, new Date(Date.now() + 5 * DAY));
    expect((await orderOf(orderId)).status).toBe("pending");

    await f.send("invoice.paid", {
      id: `in_${orderId}`,
      amount_paid: 24000,
      metadata: { order_id: orderId },
    });
    expect((await orderOf(orderId)).status).toBe("paid");
    const [read] = await db().select().from(schema.clubs).where(eq(schema.clubs.id, "c1"));
    expect(read.seatsPaid).toBe(30);
    await sweep(f);
    // (24000 - 59) * 0.85
    expect(f.asked.transfers).toMatchObject([{ amountCents: 20349 }]);
  });
});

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
    expect(await json(await post(f, "/me/leader/dashboard", "new"))).toEqual({
      url: "https://stub.stripe/dashboard",
    });
  });

  it("sees what a read has earned, and nobody else does", async () => {
    const f = fakeStripe();
    await seedRead("r1");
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
      foxingFeeCents: 284,
      refundedCents: 1000,
      netCents: 799,
      nextCursor: null,
    });
    expect(earned.orders).toMatchObject([
      { id: back, status: "refunded", buyer: { username: "two" } },
      {
        id: kept,
        status: "paid",
        price: { cents: 1000, kind: "once" },
        buyer: { username: "one" },
      },
    ]);
  });

  it("is paid out at most once a month, once enough is waiting", async () => {
    const f = fakeStripe();
    await seedRead("r1");
    const now = new Date("2027-02-10T09:00:00Z");
    f.set.balanceCents = 2499;
    expect(await leaderDomain.payLeaders(f.m, now)).toEqual({ paid: 0 });
    f.set.balanceCents = 6000;
    expect(await leaderDomain.payLeaders(f.m, now)).toEqual({ paid: 1 });
    expect(f.asked.payouts).toEqual([
      {
        accountId: "acct_leader",
        amountCents: 6000,
        currency: "usd",
        idempotencyKey: "payout:acct_leader:2027-02",
      },
    ]);
    f.set.payoutList = [
      { id: "po_1", amountCents: 6000, status: "paid", arrivesAt: Date.parse("2027-02-12") },
    ];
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
});

describe("the nightly compare", () => {
  it("corrects what a missed event left wrong", async () => {
    const f = fakeStripe();
    await seedRead("r1");
    const orderId = await buySeat(f, "r1", "reader");
    await seedRead("r2", { priceKind: "monthly" });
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
    expect(f.asked.reversals).toMatchObject([{ amountCents: 799 }]);
    expect((await orderOf("o_monthly")).status).toBe(ordersRepo.CANCELED);
    expect((await seatOf("r2", "reader")).status).toBe("ended");
    expect(await orderEvents.compareWithStripe(f.m)).toMatchObject({ corrected: 0 });
  });
});
