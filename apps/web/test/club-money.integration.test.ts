// A club's money: dues, a meeting's ticket or shared cost, a seat given to someone else, a donation, and who may see the earnings.
import { env } from "cloudflare:test";
import type * as W from "@foxing/types";
import {
  clubMoneyDomain,
  endPaidTime,
  eraseAccountData,
  ordersRepo,
  paymentsRepo,
  schema,
  seatBilling,
} from "@foxing/core";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  type Fake,
  adult,
  call,
  fakeStripe,
  orderOf,
  paid,
  paymentsOf,
  post,
  startSeat,
  datedChapters,
  pricedRead,
  sweep,
} from "./money";
import { DAY, db, json, seatOf, wipe } from "./test-api";

const member = (clubId: string, userId: string, role = "member") =>
  db()
    .insert(schema.clubMembers)
    .values({ clubId, userId, role, status: "active", joinedAt: new Date() });

/** A book club with dues (a published row with no book) led by "leader", who is seated, and its meeting next week. */
async function club(values: Partial<typeof schema.clubs.$inferInsert> = {}) {
  const f = fakeStripe();
  await pricedRead("c1", { priceKind: "yearly", priceCents: 2400, ...values });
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

/** The club with dues by the year, reading one free read "r1", and Ann, who is not yet in it. */
async function reading() {
  const f = await club();
  await pricedRead("r1", { clubId: "c1", priceCents: null, priceKind: null });
  await datedChapters("r1", 1, 2);
  await adult("ann");
  return f;
}

/** The club with dues paid once, Ann in it, and Bob and Cy, who are not. */
async function giving() {
  const f = await club({ priceKind: "once" });
  await joined("ann");
  await adult("bob");
  await adult("cy");
  return f;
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

const expire = (orderId: string) =>
  db().update(schema.orders).set({ status: "expired" }).where(eq(schema.orders.id, orderId));
const erase = (f: Fake, userId: string) =>
  eraseAccountData(
    db(),
    userId,
    {},
    seatBilling(f.m, () => false),
    [],
  );

const meetingMoney = async (f: Fake, user: string) =>
  (await json<W.BookClubMemberPage>(await call(f, "GET", "/clubs/c1", user))).meetings[0].money;

beforeEach(wipe);

describe("a club's dues", () => {
  it("are charged each year, and seat the member in what the club is reading", async () => {
    const f = await reading();
    // Joining holds the place until it is paid for, as a read's seat is held.
    const asked = await json<{ seat: W.MySeat }>(await post(f, "/reads/c1/join", "ann"));
    expect(asked.seat.status).toBe("pending_payment");
    expect((await seatOf("r1", "ann"))?.status).toBeUndefined();
    const orderId = await pay(f, "/reads/c1/checkout", "ann");
    expect(f.asked.sessions[0].line).toMatchObject({
      amountCents: 2400,
      interval: "year",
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

  it("seat nobody in the club's reads on a renewal, or when the payment finds its order closed", async () => {
    const f = await reading();
    await adult("bob");
    await post(f, "/reads/c1/join", "ann");
    const orderId = await pay(f, "/reads/c1/checkout", "ann");
    // Ann leaves the read but stays in the club: the next year's payment does not put her back.
    expect((await call(f, "DELETE", "/reads/r1/seats/me", "ann")).status).toBe(200);
    await paid(f, orderId);
    expect((await seatOf("r1", "ann"))?.status).toBe("left");

    // Cy paid for the read's seat when it had a price, and holds no place in the club: his dues payment, closed because the
    // leader removed him from the club meanwhile, leaves the seat he paid for alone.
    await adult("cy");
    await member("r1", "cy");
    await db().insert(schema.orders).values({
      id: "cy_seat",
      userId: "cy",
      kind: "seat",
      clubId: "r1",
      priceKind: "once",
      amountCents: 500,
      currency: "usd",
      status: "paid",
    });
    await post(f, "/reads/c1/join", "cy");
    const banned = await json<{ orderId: string }>(await post(f, "/reads/c1/checkout", "cy"));
    await db()
      .update(schema.clubMembers)
      .set({ status: "banned" })
      .where(and(eq(schema.clubMembers.clubId, "c1"), eq(schema.clubMembers.userId, "cy")));
    await paid(f, banned.orderId);
    expect((await seatOf("r1", "cy"))?.status).toBe("active");

    // Bob's checkout closed before his payment arrived: no seat anywhere, and the job sends the money back.
    await post(f, "/reads/c1/join", "bob");
    const late = await json<{ orderId: string }>(await post(f, "/reads/c1/checkout", "bob"));
    await expire(late.orderId);
    await paid(f, late.orderId);
    expect(await seatOf("r1", "bob")).toBeUndefined();
    await sweep(f);
    expect(f.asked.refunds.map((r) => r.paymentIntentId).sort()).toEqual(
      [`pi_${banned.orderId}`, `pi_${late.orderId}`].sort(),
    );
  });

  it("go back when the leader closes the club", async () => {
    const f = await club({ priceKind: "once" });
    await adult("ann");
    const orderId = await pay(f, "/reads/c1/checkout", "ann");
    expect((await call(f, "DELETE", "/clubs/c1", "leader")).status).toBe(200);
    expect(f.asked.refunds).toMatchObject([
      { paymentIntentId: `pi_${orderId}`, amountCents: 2400 },
    ]);
    // What the close dialog says: bringing the club back does not bring back a seat whose dues went back.
    expect((await post(f, "/clubs/c1/restore", "leader")).status).toBe(200);
    expect((await seatOf("c1", "ann"))?.status).not.toBe("active");
  });
});

describe("a meeting's ticket", () => {
  it("is paid to say going, and goes back when the buyer is no longer going", async () => {
    const f = await club();
    await joined("ann");
    // The leaders set it, and whoever made the meeting; not a member who took the turn to host it.
    const price = { priceCents: 800 };
    expect((await post(f, "/meetings/m1/host", "ann")).status).toBe(200);
    expect((await call(f, "PUT", "/meetings/m1/money", "ann", price)).status).toBe(403);
    expect((await call(f, "PUT", "/meetings/m1/money", "leader", price)).status).toBe(200);

    // Foxing charges in dollars: a club in another currency sells nothing.
    await db().update(schema.clubs).set({ currency: "gbp" }).where(eq(schema.clubs.id, "c1"));
    expect((await call(f, "PUT", "/meetings/m1/money", "leader", price)).status).toBe(409);
    await db().update(schema.clubs).set({ currency: "usd" }).where(eq(schema.clubs.id, "c1"));

    const free = await post(f, "/meetings/m1/rsvp", "ann", { status: "going" });
    expect(await json<{ code: string }>(free)).toMatchObject({ code: "payment_required" });
    // An answer already given is overwritten by the ticket.
    await post(f, "/meetings/m1/rsvp", "ann", { status: "maybe" });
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
    // A ticket holder who answered "maybe" can say going again without paying twice.
    for (const status of ["maybe", "going"])
      expect((await post(f, "/meetings/m1/rsvp", "ann", { status })).status).toBe(200);
    // Paid twice is refused; the price cannot move under someone who has paid.
    expect((await post(f, "/meetings/m1/checkout", "ann")).status).toBe(409);
    expect((await call(f, "PUT", "/meetings/m1/money", "leader", { priceCents: 900 })).status).toBe(
      409,
    );
    // The leader's share is the same as a seat's: 90% of what the card left.
    await sweep(f);
    expect((await paymentsOf(orderId))[0]).toMatchObject({ transferCents: 666, feeCents: 75 });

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

  it("goes back with the dues of a member who takes their refund", async () => {
    const f = await club({ priceKind: "once" });
    await adult("ann");
    const dues = await pay(f, "/reads/c1/checkout", "ann");
    await call(f, "PUT", "/meetings/m1/money", "leader", { priceCents: 800 });
    const ticket = await pay(f, "/meetings/m1/checkout", "ann");
    expect((await post(f, `/orders/${dues}/refund`, "ann")).status).toBe(200);
    expect((await seatOf("c1", "ann"))?.status).toBe("ended");
    expect(await orderOf(ticket)).toMatchObject({ status: "refunded" });
  });

  it("sells its last place once when two people ask together", async () => {
    const f = await club({ priceKind: null, priceCents: null });
    await joined("ann");
    await joined("bob");
    await db().update(schema.clubMeetings).set({ rsvpLimit: 1, priceCents: 800 });
    const both = await Promise.all(
      ["ann", "bob"].map(async (who) => post(f, "/meetings/m1/checkout", who)),
    );
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const open = await db().select().from(schema.orders).where(eq(schema.orders.status, "pending"));
    expect(open).toHaveLength(1);
  });

  it("is never the leader's to buy, and the last place is not sold twice", async () => {
    const f = await club();
    await joined("ann");
    await joined("bob");
    await db().update(schema.clubMeetings).set({ rsvpLimit: 1 });
    await call(f, "PUT", "/meetings/m1/money", "leader", { priceCents: 800 });
    // The money is the leader's own: they say going for free, and are sold nothing, here or as a gift.
    expect((await post(f, "/meetings/m1/rsvp", "leader", { status: "going" })).status).toBe(200);
    expect((await post(f, "/meetings/m1/checkout", "leader")).status).toBe(409);
    expect((await post(f, "/reads/c1/gift", "leader")).status).toBe(409);

    // Their free answer holds a place too, until they give it up.
    expect((await post(f, "/meetings/m1/checkout", "ann")).status).toBe(409);
    await post(f, "/meetings/m1/rsvp", "leader", { status: "not_going" });
    // Ann's open checkout holds the one place, and the price, until it is paid or runs out.
    expect((await post(f, "/meetings/m1/checkout", "ann")).status).toBe(200);
    expect((await post(f, "/meetings/m1/checkout", "bob")).status).toBe(409);
    expect((await call(f, "PUT", "/meetings/m1/money", "leader", {})).status).toBe(409);
  });

  it("leaves a place to whoever was going before the price, and to a ticket whatever its holder answers since", async () => {
    const f = await club({ priceKind: null, priceCents: null });
    for (const who of ["ann", "bob", "cy"]) await joined(who);
    await db().update(schema.clubMeetings).set({ rsvpLimit: 2 });
    await post(f, "/meetings/m1/rsvp", "ann", { status: "going" });
    await call(f, "PUT", "/meetings/m1/money", "leader", { priceCents: 800 });
    // Ann was promised her place: she keeps it, and says what she brings, without paying.
    const bringing = { status: "going", bringing: "the wine" };
    expect((await post(f, "/meetings/m1/rsvp", "ann", bringing)).status).toBe(200);
    // So one place of the two is for sale.
    const ticket = await pay(f, "/meetings/m1/checkout", "bob");
    expect((await post(f, "/meetings/m1/checkout", "cy")).status).toBe(409);
    // Bob's paid place is his while he says maybe: the leader's own answer waits, and Bob can go again.
    await post(f, "/meetings/m1/rsvp", "bob", { status: "maybe" });
    await post(f, "/meetings/m1/rsvp", "leader", { status: "going" });
    expect(await rsvpOf("leader")).toBe("waitlisted");
    await post(f, "/meetings/m1/rsvp", "bob", { status: "going" });
    expect(await rsvpOf("bob")).toBe("going");
    expect(await orderOf(ticket)).toMatchObject({ status: "paid" });
  });

  it("goes back when its payment finds the order closed, and when its holder leaves or is removed", async () => {
    const f = await club({ priceKind: null, priceCents: null });
    await joined("ann");
    await joined("bob");
    await joined("cy");
    await call(f, "PUT", "/meetings/m1/money", "leader", { priceCents: 800 });
    // Ann pays a checkout the under-18 signal from her phone's store had already closed.
    const late = await json<{ orderId: string }>(await post(f, "/meetings/m1/checkout", "ann"));
    const signal = { source: "apple", lowerBound: 13, upperBound: 17 };
    expect((await post(f, "/me/age-signal", "ann", signal)).status).toBe(200);
    expect(await orderOf(late.orderId)).toMatchObject({ status: "expired" });
    await paid(f, late.orderId);
    expect(await rsvpOf("ann")).toBeUndefined();
    await sweep(f);
    expect(f.asked.refunds).toMatchObject([{ paymentIntentId: `pi_${late.orderId}` }]);

    const bob = await pay(f, "/meetings/m1/checkout", "bob");
    const cy = await pay(f, "/meetings/m1/checkout", "cy");
    // Bob's first checkout had closed; its payment arrives after his second was paid. It goes back, and he is still going.
    const [stray] = await db()
      .insert(schema.orders)
      .values({
        ...(await orderOf(bob)),
        id: "stray",
        status: "expired",
        stripeCheckoutId: null,
        stripePaymentIntentId: null,
      })
      .returning();
    await paid(f, stray.id);
    await sweep(f);
    expect(await orderOf("stray")).toMatchObject({ status: "refunded" });
    expect(await rsvpOf("bob")).toBe("going");
    expect((await post(f, "/reads/c1/seats/bob/ban", "leader")).status).toBe(200);
    expect((await call(f, "DELETE", "/reads/c1/seats/me", "cy")).status).toBe(200);
    expect(await orderOf(bob)).toMatchObject({ status: "refunded" });
    expect(await orderOf(cy)).toMatchObject({ status: "refunded" });
  });

  it("stays good when the member who started the meeting deletes their account", async () => {
    const f = await club();
    await joined("ann");
    await joined("bob");
    await db().update(schema.clubMeetings).set({ createdBy: "bob" });
    await call(f, "PUT", "/meetings/m1/money", "leader", { priceCents: 800 });
    const orderId = await pay(f, "/meetings/m1/checkout", "ann");
    await erase(f, "bob");
    // The meeting is the leader's now, and Ann's ticket is still a ticket to it.
    expect(await db().select().from(schema.clubMeetings)).toMatchObject([{ createdBy: "leader" }]);
    expect(await orderOf(orderId)).toMatchObject({ meetingId: "m1", status: "paid" });
    expect((await post(f, "/meetings/m1/rsvp", "ann", { status: "not_going" })).status).toBe(200);
    expect(await orderOf(orderId)).toMatchObject({ status: "refunded" });
  });

  it("follows a new leader while its checkout is open", async () => {
    const f = await club();
    await joined("ann");
    await call(f, "PUT", "/meetings/m1/money", "leader", { priceCents: 800 });
    const { orderId } = await json<{ orderId: string }>(
      await post(f, "/meetings/m1/checkout", "ann"),
    );
    await paymentsRepo.setReadTransfer(db(), "c1", "none");
    expect(await orderOf(orderId)).toMatchObject({ transfer: "none" });
  });
});

describe("a meeting's shared cost", () => {
  it("is the same share for each person, shown to all, never more than the cost, with no fee to Foxing", async () => {
    const f = await club();
    for (const who of ["ann", "bob", "cy", "dee"]) await joined(who);
    // The whole cost, and what each person pays toward it.
    const note = { costNote: "Room and snacks" };
    const put = (body: object) => call(f, "PUT", "/meetings/m1/money", "leader", body);
    expect((await put({ costCents: 5000, ...note })).status).toBe(422);
    expect((await put({ costCents: 5000, priceCents: 6000, ...note })).status).toBe(422);
    expect((await put({ costCents: 5000, priceCents: 2000, ...note })).status).toBe(200);
    // Saying going is free here; paying comes after.
    for (const who of ["leader", "ann", "bob"])
      expect((await post(f, "/meetings/m1/rsvp", who, { status: "going" })).status).toBe(200);
    expect(await meetingMoney(f, "ann")).toMatchObject({
      costCents: 5000,
      costNote: "Room and snacks",
      priceCents: 2000,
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

    // The last share is what is left of the cost, and once it is covered nobody is asked for more.
    await pay(f, "/meetings/m1/checkout", "bob");
    expect(await orderOf(await pay(f, "/meetings/m1/checkout", "cy"))).toMatchObject({
      amountCents: 1000,
    });
    expect(await meetingMoney(f, "dee")).toMatchObject({ paidCents: 5000, dueCents: 0 });
    expect((await post(f, "/meetings/m1/checkout", "dee")).status).toBe(409);

    // A share given back is owed again, and the next person pays it.
    expect((await post(f, "/meetings/m1/rsvp", "cy", { status: "not_going" })).status).toBe(200);
    expect(await meetingMoney(f, "dee")).toMatchObject({ paidCents: 4000, dueCents: 1000 });
    expect(await orderOf(await pay(f, "/meetings/m1/checkout", "dee"))).toMatchObject({
      amountCents: 1000,
    });
  });

  it("counts as covered when less than a card can be charged is left", async () => {
    const f = await club();
    await joined("ann");
    await joined("bob");
    await db().update(schema.clubMeetings).set({ costCents: 2020, priceCents: 2000 });
    await pay(f, "/meetings/m1/checkout", "ann");
    expect(await meetingMoney(f, "bob")).toMatchObject({ paidCents: 2000, dueCents: 0 });
    expect((await post(f, "/meetings/m1/checkout", "bob")).status).toBe(409);
  });
});

describe("a seat given to someone else", () => {
  it("is paid by one person and claimed once by whoever opens its link", async () => {
    const f = await giving();
    const orderId = await pay(f, "/reads/c1/gift", "ann");
    const { gifts } = await json<{ gifts: W.Gift[] }>(
      await call(f, "GET", "/reads/c1/gifts", "ann"),
    );
    const code = gifts[0].code;
    expect(gifts[0].order).toMatchObject({ id: orderId, kind: "gift", refundableCents: 2400 });
    expect(code).toBeTruthy();
    // Its link's page says where the seat is, and nothing for a link that is not a gift.
    const preview = (who: string) => clubMoneyDomain.giftPreview(db(), code ?? "", who);
    expect(await preview("bob")).toMatchObject({ claimed: false, path: expect.any(String) });
    expect(await clubMoneyDomain.giftPreview(db(), "nothing", "bob")).toBeNull();

    expect(await json(await post(f, `/gifts/${code}/claim`, "bob"))).toEqual({ readId: "c1" });
    // Opened again by Bob it sends him on to his seat; for anyone else it is no longer there.
    expect(await preview("bob")).toMatchObject({ claimed: true });
    expect(await preview("cy")).toBeNull();
    expect((await seatOf("c1", "bob"))?.status).toBe("active");
    expect(await orderOf(orderId)).toMatchObject({ forUserId: "bob" });
    // Cy, who came too late, keeps the seat they were already paying for.
    await startSeat(f, "c1", "cy");
    expect((await post(f, `/gifts/${code}/claim`, "cy")).status).toBe(409);
    expect((await seatOf("c1", "cy"))?.status).toBe("pending_payment");
    // Claimed, its link is spent.
    const after = await json<{ gifts: W.Gift[] }>(await call(f, "GET", "/reads/c1/gifts", "ann"));
    expect(after.gifts[0].code).toBeNull();

    // Asked again, Bob's claim answers the same; the seat is his, so Ann cannot take it back.
    expect((await post(f, `/gifts/${code}/claim`, "bob")).status).toBe(200);
    expect((await post(f, `/orders/${orderId}/refund`, "ann")).status).toBe(409);

    // The leader removes Bob: the gift's money goes back to Ann, who paid.
    expect((await post(f, "/reads/c1/seats/bob/ban", "leader")).status).toBe(200);
    expect(f.asked.refunds).toMatchObject([
      { paymentIntentId: `pi_${orderId}`, amountCents: 2400 },
    ]);
  });

  it("asks the rules and questions of a gift's taker, and lets nobody pay their way past them", async () => {
    const f = await giving();
    await db()
      .update(schema.clubs)
      .set({ rules: "Be kind.", joinQuestions: ["Why this book?"] })
      .where(eq(schema.clubs.id, "c1"));
    await pay(f, "/reads/c1/gift", "ann");
    const { gifts } = await json<{ gifts: W.Gift[] }>(
      await call(f, "GET", "/reads/c1/gifts", "ann"),
    );
    const claim = `/gifts/${gifts[0].code}/claim`;
    expect((await post(f, claim, "bob")).status).toBe(422);
    expect((await post(f, "/reads/c1/checkout", "cy", {})).status).toBe(422);
    expect(await seatOf("c1", "bob")).toBeUndefined();
    const asked = { agreeRules: true, answers: ["For the letters"] };
    expect((await post(f, claim, "bob", asked)).status).toBe(200);
    expect(await seatOf("c1", "bob")).toMatchObject({
      status: "active",
      joinAnswers: ["For the letters"],
    });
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
    expect(f.asked.sessions.at(-1)?.line).toMatchObject({ interval: null });
    await post(f, `/gifts/${(await orderOf(orderId)).giftCode}/claim`, "bob");
    expect(await noticesOf("gift_claimed")).toEqual([
      ["ann", expect.stringContaining(" now has the seat you gave in ")],
    ]);
    const end = (await orderOf(orderId)).periodEnd?.getTime() ?? 0;
    expect(end).toBeGreaterThan(Date.now() + 364 * DAY);

    expect(await endPaidTime(db(), new Date(end - DAY))).toBe(0);
    expect(await endPaidTime(db(), new Date(end + DAY))).toBe(1);
    expect((await seatOf("c1", "bob"))?.status).toBe("ended");
  });

  it("is claimed only by someone who could join, and finishes a claim that was cut short", async () => {
    const f = await giving();
    const orderId = await pay(f, "/reads/c1/gift", "ann");
    const code = (await orderOf(orderId)).giftCode;
    // Someone the leader has blocked finds no gift, as they find no club.
    await db().insert(schema.blocks).values({ blockerId: "leader", blockedId: "cy" });
    expect((await post(f, `/gifts/${code}/claim`, "cy")).status).toBe(404);

    // Bob had a checkout of his own open for the same seat: the claim closes it, so nothing is charged beside the gift.
    await post(f, "/reads/c1/join", "bob");
    const own = await json<{ orderId: string }>(await post(f, "/reads/c1/checkout", "bob"));
    // The claim was written but its seat was not, as when the Worker stops between the two: asking again seats him.
    await db().update(schema.orders).set({ forUserId: "bob" }).where(eq(schema.orders.id, orderId));
    expect((await post(f, `/gifts/${code}/claim`, "bob")).status).toBe(200);
    expect((await seatOf("c1", "bob"))?.status).toBe("active");
    expect(await orderOf(own.orderId)).toMatchObject({ status: "expired" });
    expect(f.asked.expired).toContain(`cs_${own.orderId}`);
  });

  it("tells a removed person why, and leaves the invitation of whoever loses a race for it", async () => {
    const f = await giving();
    const code = (await orderOf(await pay(f, "/reads/c1/gift", "ann"))).giftCode;
    await db()
      .insert(schema.clubMembers)
      .values([
        { clubId: "c1", userId: "bob", status: "invited" },
        { clubId: "c1", userId: "cy", status: "banned" },
      ]);
    const removed = await post(f, `/gifts/${code}/claim`, "cy");
    expect(removed.status).toBe(403);
    expect(await json(removed)).toMatchObject({ detail: "You were removed from this read." });

    // Someone else claims it while Bob's claim is under way: his seat is held, then the gift is found taken.
    await env.DB.exec(
      "CREATE TRIGGER gift_race AFTER UPDATE OF status ON club_members WHEN NEW.status = 'pending_payment' " +
        "BEGIN UPDATE orders SET for_user_id = 'ann' WHERE gift_code IS NOT NULL; END",
    );
    const lost = await post(f, `/gifts/${code}/claim`, "bob");
    await env.DB.exec("DROP TRIGGER gift_race");
    expect(lost.status).toBe(409);
    expect((await seatOf("c1", "bob"))?.status).toBe("invited");
  });

  it("keeps its seat when an older order of the same reader is refunded, and is spent when its reader's account goes", async () => {
    const f = await giving();
    // Bob paid for a seat once, and left.
    const old = await pay(f, "/reads/c1/checkout", "bob");
    expect((await call(f, "DELETE", "/reads/c1/seats/me", "bob")).status).toBe(200);
    const orderId = await pay(f, "/reads/c1/gift", "ann");
    const code = (await orderOf(orderId)).giftCode;
    expect((await post(f, `/gifts/${code}/claim`, "bob")).status).toBe(200);
    expect((await post(f, `/orders/${old}/refund`, "leader")).status).toBe(200);
    expect(await orderOf(old)).toMatchObject({ status: "refunded" });
    expect((await seatOf("c1", "bob"))?.status).toBe("active");

    await erase(f, "bob");
    // The link does not open again for someone else, and Ann cannot take back a gift that was used.
    expect((await post(f, `/gifts/${code}/claim`, "cy")).status).toBe(404);
    expect((await post(f, `/orders/${orderId}/refund`, "ann")).status).toBe(409);
  });

  it("is not sold for a read that has finished", async () => {
    const f = await club({ priceKind: "once", finishedAt: new Date() });
    await joined("ann");
    expect((await post(f, "/reads/c1/gift", "ann")).status).toBe(409);
  });
});

const noticesOf = async (type: string) =>
  (await db().select().from(schema.notifications))
    .filter((n) => n.type === type)
    .map((n) => [n.userId, n.body]);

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
    expect((await paymentsOf(orderId))[0]).toMatchObject({ transferCents: 1296 });
    expect(await noticesOf("money_received")).toEqual([
      ["leader", expect.stringMatching(/ gave \$15\.00 to .+\.$/)],
    ]);

    expect((await post(f, `/orders/${orderId}/refund`, "ann")).status).toBe(409);
    expect((await post(f, `/orders/${orderId}/refund`, "leader")).status).toBe(200);
    // Refunded in full, and Ann's seat in the club is untouched.
    expect(f.asked.refunds).toMatchObject([
      { paymentIntentId: `pi_${orderId}`, amountCents: 1500 },
    ]);
    expect(await orderOf(orderId)).toMatchObject({ status: "refunded", refundedCents: 1500 });
    expect((await seatOf("c1", "ann"))?.status).toBe("active");
    // Said once, to whoever's money it is.
    expect(await noticesOf("money_back")).toEqual([
      ["ann", expect.stringMatching(/^\$15\.00 for .+ has been returned to you\.$/)],
    ]);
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

describe("a club with no price of its own", () => {
  const free = { priceKind: null, priceCents: null, currency: null };

  it("takes a donation and sells a ticket, and says it can be given to", async () => {
    const f = await club(free);
    await joined("ann");
    const page = await json<{ takesMoney: boolean }>(await call(f, "GET", "/clubs/c1", "ann"));
    expect(page.takesMoney).toBe(true);
    const price = { priceCents: 800 };
    expect((await call(f, "PUT", "/meetings/m1/money", "leader", price)).status).toBe(200);
    const orderId = await pay(f, "/reads/c1/give", "ann", { amountCents: 500 });
    expect((await orderOf(orderId)).status).toBe("paid");
  });
});

describe("a seat nobody joined for", () => {
  const asks = { rules: "Be kind.", joinQuestions: ["Why this club?"] };

  it("is not sold past the rules and questions", async () => {
    const f = await club(asks);
    await adult("ann");
    expect((await post(f, "/reads/c1/checkout", "ann")).status).toBe(422);
    expect(f.asked.sessions).toHaveLength(0);
    const said = { agreeRules: true, answers: ["The books"] };
    expect((await post(f, "/reads/c1/join", "ann", said)).status).toBe(201);
    expect((await post(f, "/reads/c1/checkout", "ann")).status).toBe(200);
  });

  it("is not given past them, nor past a waiting list", async () => {
    const f = await club();
    await joined("fay");
    await adult("gus");
    const orderId = await pay(f, "/reads/c1/gift", "fay");
    const [{ giftCode }] = await db()
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.id, orderId));
    const claim = (body?: object) => post(f, `/gifts/${giftCode}/claim`, "gus", body);
    await db().update(schema.clubs).set(asks).where(eq(schema.clubs.id, "c1"));
    expect((await claim()).status).toBe(422);
    // Full: the leader has the only place.
    await db().update(schema.clubs).set({ maxMembers: 1 }).where(eq(schema.clubs.id, "c1"));
    const said = { agreeRules: true, answers: ["The books"] };
    expect((await claim(said)).status).toBe(409);
    // Waiting, so that the same link works once there is a place.
    expect((await seatOf("c1", "gus"))?.status).toBe("waitlisted");
    // A place frees: the line moves them up, and the link takes it.
    await db().update(schema.clubs).set({ maxMembers: null }).where(eq(schema.clubs.id, "c1"));
    await db()
      .update(schema.clubMembers)
      .set({ status: "pending_payment" })
      .where(eq(schema.clubMembers.userId, "gus"));
    expect((await claim(said)).status).toBe(200);
    expect(await seatOf("c1", "gus")).toMatchObject({
      status: "active",
      joinAnswers: ["The books"],
    });
  });
});

describe("what goes with a seat, and who may call a meeting off", () => {
  it("drops the leave to see earnings with the seat", async () => {
    const f = await club();
    await joined("ann");
    expect(
      (await call(f, "PUT", "/reads/c1/members/ann/sees-money", "leader", { seesMoney: true }))
        .status,
    ).toBe(200);
    expect((await call(f, "DELETE", "/reads/c1/seats/me", "ann")).status).toBe(200);
    expect((await seatOf("c1", "ann"))?.seesMoney).toBe(false);
    // A seat that ends (its order refunded or lapsed) drops it the same way.
    await db()
      .update(schema.clubMembers)
      .set({ status: "active", seesMoney: true })
      .where(eq(schema.clubMembers.userId, "ann"));
    await db().batch([ordersRepo.setSeatStmt(db(), "c1", "ann", "ended", ["active"])]);
    expect(await seatOf("c1", "ann")).toMatchObject({ status: "ended", seesMoney: false });
  });

  it("leaves a meeting that has begun to the leaders", async () => {
    const f = await club();
    await joined("ann");
    await db()
      .update(schema.clubMeetings)
      .set({ hostId: "ann", meetingDate: new Date(Date.now() - DAY) })
      .where(eq(schema.clubMeetings.id, "m1"));
    expect((await post(f, "/meetings/m1/cancel", "ann")).status).toBe(403);
    // Nor by moving it to a later day first.
    const later = { meetingDate: Date.now() + DAY };
    expect((await call(f, "PATCH", "/meetings/m1", "ann", later)).status).toBe(403);
    expect((await post(f, "/meetings/m1/cancel", "leader")).status).toBe(200);
  });
});
