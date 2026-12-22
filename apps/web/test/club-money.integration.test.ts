// A club's money: dues, a meeting's ticket or shared cost, a seat given to someone else, a donation, and who may see the earnings.
import type * as W from "@foxing/types";
import { clubMoneyDomain, schema } from "@foxing/core";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  type Fake,
  DAY,
  adult,
  call,
  db,
  fakeStripe,
  json,
  orderOf,
  paid,
  paymentsOf,
  post,
  seatOf,
  seedChapters,
  seedRead,
  sweep,
} from "./money";

const member = (clubId: string, userId: string, role = "member") =>
  db()
    .insert(schema.clubMembers)
    .values({ clubId, userId, role, status: "active", joinedAt: new Date() });

/** A book club with dues (a published row with no book) led by "leader", who is seated, and its meeting next week. */
async function club(values: Partial<typeof schema.clubs.$inferInsert> = {}) {
  const f = fakeStripe();
  await seedRead("c1", { priceKind: "yearly", priceCents: 2400, ...values });
  await member("c1", "leader", "owner");
  await db()
    .insert(schema.clubMeetings)
    .values({
      id: "m1",
      clubId: "c1",
      createdBy: "leader",
      title: "March meeting",
      meetingDate: new Date(Date.now() + 7 * DAY),
    });
  return f;
}

/** An adult member of the club who pays nothing for their seat. */
async function joined(userId: string) {
  await adult(userId);
  await member("c1", userId);
}

/** Opens a checkout at `path` and has Stripe say it was paid; returns the order id. */
async function pay(f: Fake, path: string, user: string, body?: unknown) {
  const res = await post(f, path, user, body);
  expect(res.status).toBe(200);
  const { orderId } = await json<{ orderId: string }>(res);
  await paid(f, orderId);
  return orderId;
}

const rsvpOf = async (userId: string) =>
  (
    await db()
      .select()
      .from(schema.clubMeetingRsvps)
      .where(
        and(
          eq(schema.clubMeetingRsvps.meetingId, "m1"),
          eq(schema.clubMeetingRsvps.userId, userId),
        ),
      )
  )[0]?.status;

const meetingMoney = async (f: Fake, user: string) =>
  (await json<W.BookClubMemberPage>(await call(f, "GET", "/clubs/c1", user))).meetings[0].money;

describe("a club's dues", () => {
  it("are charged each year, and seat the member in what the club is reading", async () => {
    const f = await club();
    await seedRead("r1", { clubId: "c1", priceCents: null, priceKind: null });
    await seedChapters("r1", 1, 2);
    await adult("ann");
    // Joining holds the place until it is paid for, as a read's seat is held.
    const asked = await json<{ seat: W.MySeat }>(await post(f, "/reads/c1/join", "ann"));
    expect(asked.seat.status).toBe("pending_payment");
    expect((await seatOf("r1", "ann"))?.status).toBeUndefined();
    const orderId = await pay(f, "/reads/c1/checkout", "ann");
    expect(f.asked.sessions[0].line).toMatchObject({
      amountCents: 2400,
      monthly: true,
      yearly: true,
    });
    expect((await seatOf("c1", "ann"))?.status).toBe("active");
    expect((await seatOf("r1", "ann"))?.status).toBe("active");

    // Stripe says the subscription is over: the club seat ends, and the seat it carried in the club's read with it.
    await db()
      .update(schema.orders)
      .set({ stripeSubscriptionId: "sub_ann" })
      .where(eq(schema.orders.id, orderId));
    f.set.subs.set("sub_ann", { status: "canceled", orderId });
    await f.send("customer.subscription.deleted", { id: "sub_ann", customer: "cus_ann" });
    expect((await seatOf("c1", "ann"))?.status).toBe("ended");
    expect((await seatOf("r1", "ann"))?.status).toBe("ended");
  });

  it("are set when the club is made, only by a leader who can be paid", async () => {
    const f = fakeStripe();
    await adult("lead");
    const input = {
      name: "Thursday readers",
      price: { cents: 500, currency: "usd", kind: "yearly" },
    };
    const refused = await post(f, "/clubs", "lead", input);
    expect(await json<{ code: string }>(refused)).toMatchObject({ code: "payouts_required" });
    expect(await db().select().from(schema.clubs)).toEqual([]);

    await db().insert(schema.leaderAccounts).values({
      userId: "lead",
      stripeAccountId: "acct_lead",
      status: "enabled",
      payoutsEnabled: true,
      currency: "usd",
    });
    const made = await json<{ club: W.BookClubCard }>(await post(f, "/clubs", "lead", input));
    const [row] = await db().select().from(schema.clubs).where(eq(schema.clubs.id, made.club.id));
    expect(row).toMatchObject({ priceCents: 500, priceKind: "yearly" });
    // A read is never sold by the year.
    expect((await call(f, "PATCH", "/reads/c1", "lead", { price: input.price })).status).toBe(422);
  });

  it("go back when the leader closes the club", async () => {
    const f = await club({ priceKind: "once" });
    await adult("ann");
    const orderId = await pay(f, "/reads/c1/checkout", "ann");
    expect((await call(f, "DELETE", "/clubs/c1", "leader")).status).toBe(200);
    expect(f.asked.refunds).toMatchObject([
      { paymentIntentId: `pi_${orderId}`, amountCents: 2400 },
    ]);
  });
});

describe("a meeting's ticket", () => {
  it("is paid to say going, and goes back when the buyer is no longer going", async () => {
    const f = await club();
    await joined("ann");
    // Only the leaders or the host set it.
    const price = { priceCents: 800 };
    expect((await call(f, "PUT", "/meetings/m1/money", "ann", price)).status).toBe(403);
    expect((await call(f, "PUT", "/meetings/m1/money", "leader", price)).status).toBe(200);

    const free = await post(f, "/meetings/m1/rsvp", "ann", { status: "going" });
    expect(await json<{ code: string }>(free)).toMatchObject({ code: "payment_required" });
    expect(await meetingMoney(f, "ann")).toMatchObject({
      priceCents: 800,
      dueCents: 800,
      paidBy: [],
    });

    const orderId = await pay(f, "/meetings/m1/checkout", "ann");
    expect(await orderOf(orderId)).toMatchObject({
      kind: "ticket",
      meetingId: "m1",
      status: "paid",
    });
    expect(await rsvpOf("ann")).toBe("going");
    expect(await meetingMoney(f, "ann")).toMatchObject({ paidBy: ["ann"], myOrderId: orderId });
    // Paid twice is refused; the price cannot move under someone who has paid.
    expect((await post(f, "/meetings/m1/checkout", "ann")).status).toBe(409);
    expect((await call(f, "PUT", "/meetings/m1/money", "leader", { priceCents: 900 })).status).toBe(
      409,
    );
    // The leader's share is the same as a seat's: 85% of what the card left.
    await sweep(f);
    expect((await paymentsOf(orderId))[0]).toMatchObject({ transferCents: 629, feeCents: 112 });

    expect((await post(f, "/meetings/m1/rsvp", "ann", { status: "not_going" })).status).toBe(200);
    expect(f.asked.refunds).toMatchObject([{ amountCents: 800 }]);
    expect(await orderOf(orderId)).toMatchObject({ status: "refunded" });
    expect(await rsvpOf("ann")).toBe("not_going");
  });

  it("goes back to everyone when the meeting is called off, and not once it has begun", async () => {
    const f = await club();
    await joined("ann");
    await joined("bob");
    await call(f, "PUT", "/meetings/m1/money", "leader", { priceCents: 800 });
    await pay(f, "/meetings/m1/checkout", "ann");
    const bob = await pay(f, "/meetings/m1/checkout", "bob");
    // The meeting has begun by the time Bob changes his mind: nothing goes back.
    await db()
      .update(schema.clubMeetings)
      .set({ meetingDate: new Date(Date.now() - 1000) });
    await post(f, "/meetings/m1/rsvp", "bob", { status: "not_going" });
    expect(f.asked.refunds).toEqual([]);
    expect(await orderOf(bob)).toMatchObject({ status: "paid" });

    await db()
      .update(schema.clubMeetings)
      .set({ meetingDate: new Date(Date.now() + DAY) });
    expect((await post(f, "/meetings/m1/cancel", "leader")).status).toBe(200);
    expect(f.asked.refunds.map((r) => r.amountCents)).toEqual([800, 800]);
  });
});

describe("a meeting's shared cost", () => {
  it("is split over everyone going, shown to all, and passed on with no fee to Foxing", async () => {
    const f = await club();
    await joined("ann");
    await joined("bob");
    const cost = { costCents: 6000, costNote: "Room and snacks" };
    expect((await call(f, "PUT", "/meetings/m1/money", "leader", cost)).status).toBe(200);
    // Saying going is free here; paying comes after.
    for (const who of ["leader", "ann", "bob"])
      expect((await post(f, "/meetings/m1/rsvp", who, { status: "going" })).status).toBe(200);
    expect(await meetingMoney(f, "ann")).toMatchObject({
      costCents: 6000,
      costNote: "Room and snacks",
      dueCents: 2000,
      paidCents: 0,
    });

    const orderId = await pay(f, "/meetings/m1/checkout", "ann");
    expect(await orderOf(orderId)).toMatchObject({
      kind: "ticket",
      priceKind: "share",
      amountCents: 2000,
    });
    expect(await meetingMoney(f, "bob")).toMatchObject({ paidCents: 2000, paidBy: ["ann"] });
    await sweep(f);
    // All of it, less only what the card cost.
    expect((await paymentsOf(orderId))[0]).toMatchObject({ transferCents: 1941, feeCents: 0 });
  });
});

describe("a seat given to someone else", () => {
  it("is paid by one person and claimed once by whoever opens its link", async () => {
    const f = await club({ priceKind: "once" });
    await joined("ann");
    await adult("bob");
    await adult("cy");
    const orderId = await pay(f, "/reads/c1/gift", "ann");
    const { gifts } = await json<{ gifts: W.Gift[] }>(
      await call(f, "GET", "/reads/c1/gifts", "ann"),
    );
    const code = gifts[0].code;
    expect(gifts[0].order).toMatchObject({ id: orderId, kind: "gift", refundableCents: 2400 });
    expect(code).toBeTruthy();

    expect(await json(await post(f, `/gifts/${code}/claim`, "bob"))).toEqual({ readId: "c1" });
    expect((await seatOf("c1", "bob"))?.status).toBe("active");
    expect(await orderOf(orderId)).toMatchObject({ forUserId: "bob" });
    expect((await post(f, `/gifts/${code}/claim`, "cy")).status).toBe(409);
    expect(await seatOf("c1", "cy")).toBeUndefined();
    // Claimed, its link is spent.
    const after = await json<{ gifts: W.Gift[] }>(await call(f, "GET", "/reads/c1/gifts", "ann"));
    expect(after.gifts[0].code).toBeNull();

    // The leader removes Bob: the gift's money goes back to Ann, who paid.
    expect((await post(f, "/reads/c1/seats/bob/ban", "leader")).status).toBe(200);
    expect(f.asked.refunds).toMatchObject([
      { paymentIntentId: `pi_${orderId}`, amountCents: 2400 },
    ]);
  });

  it("goes back in full while nobody has claimed it, and a year of dues given ends after its year", async () => {
    const f = await club();
    await joined("ann");
    await adult("bob");
    const unclaimed = await pay(f, "/reads/c1/gift", "ann");
    expect((await post(f, `/orders/${unclaimed}/refund`, "ann")).status).toBe(200);
    const gone = (await orderOf(unclaimed)).giftCode;
    expect((await post(f, `/gifts/${gone}/claim`, "bob")).status).toBe(404);

    const orderId = await pay(f, "/reads/c1/gift", "ann");
    // A gift is one payment, never a subscription.
    expect(f.asked.sessions.at(-1)?.line).toMatchObject({ monthly: false });
    await post(f, `/gifts/${(await orderOf(orderId)).giftCode}/claim`, "bob");
    const end = (await orderOf(orderId)).periodEnd?.getTime() ?? 0;
    expect(end).toBeGreaterThan(Date.now() + 364 * DAY);

    expect(await clubMoneyDomain.endGiftedSeats(db(), new Date(end - DAY))).toBe(0);
    expect(await clubMoneyDomain.endGiftedSeats(db(), new Date(end + DAY))).toBe(1);
    expect((await seatOf("c1", "bob"))?.status).toBe("ended");
  });
});

describe("a donation", () => {
  it("buys nothing, reaches the leader like a seat's price, and only the leader gives it back", async () => {
    const f = await club();
    await joined("ann");
    expect((await post(f, "/reads/c1/give", "ann", { amountCents: 50 })).status).toBe(422);
    const orderId = await pay(f, "/reads/c1/give", "ann", { amountCents: 1500 });
    expect(await orderOf(orderId)).toMatchObject({
      kind: "give",
      amountCents: 1500,
      status: "paid",
    });
    await sweep(f);
    expect((await paymentsOf(orderId))[0]).toMatchObject({ transferCents: 1224 });

    expect((await post(f, `/orders/${orderId}/refund`, "ann")).status).toBe(409);
    expect((await post(f, `/orders/${orderId}/refund`, "leader")).status).toBe(200);
    // Refunded in full, and Ann's seat in the club is untouched.
    expect(await orderOf(orderId)).toMatchObject({ status: "refunded" });
    expect((await seatOf("c1", "ann"))?.status).toBe("active");
  });
});

describe("the money helper", () => {
  it("is a member the leader lets see the earnings", async () => {
    const f = await club();
    await joined("ann");
    await joined("bob");
    expect((await call(f, "GET", "/reads/c1/earnings", "ann")).status).toBe(403);
    const on = { seesMoney: true };
    expect((await call(f, "PUT", "/reads/c1/members/ann/sees-money", "bob", on)).status).toBe(403);
    expect((await call(f, "PUT", "/reads/c1/members/ann/sees-money", "leader", on)).status).toBe(
      200,
    );
    expect((await call(f, "GET", "/reads/c1/earnings", "ann")).status).toBe(200);
    expect((await call(f, "GET", "/reads/c1/earnings", "bob")).status).toBe(403);
  });
});
