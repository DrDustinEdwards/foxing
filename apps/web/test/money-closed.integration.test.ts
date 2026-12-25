// The API while payments between readers and writers' pages are not open (NOT_OPEN, packages/client/src/not-open.ts): nothing that
// takes money can be started, and what began before can still be read, changed, ended, and refunded.
import { schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { adult, buySeat, datedChapters, fakeStripe, orderOf, pricedRead } from "./money";
import { callApi, DAY, db, json, testApi, wipe } from "./test-api";

beforeEach(wipe);

const PRICE = { cents: 500, currency: "usd", kind: "once" };
const NOTHING = { priceCents: null, currency: null, priceKind: null };

/** A leader who can be paid, a reader with a paid seat in "sold", and the API closed since. */
async function closed() {
  const f = fakeStripe();
  await pricedRead("sold");
  await datedChapters("sold", 1, 3);
  await pricedRead("draft", { publishedAt: null });
  await pricedRead("free", NOTHING);
  for (const clubId of ["sold", "free"])
    await db().insert(schema.clubMembers).values({ clubId, userId: "leader", role: "owner" });
  const orderId = await buySeat(f, "sold", "reader");
  await db()
    .insert(schema.clubMeetings)
    .values({
      id: "m1",
      clubId: "free",
      createdBy: "leader",
      title: "Tea",
      meetingDate: new Date(Date.now() + DAY),
    });
  const api = testApi({
    open: { money: false, writers: false },
    resolveBilling: () => ({ client: f.client, prices: { monthly: "m", annual: "a" } }),
  });
  const as = (user: string, method: string, path: string, body?: unknown) =>
    callApi(api, path, { method, user, body });
  return { f, as, orderId };
}

it("starts nothing that takes money", async () => {
  const { f, as } = await closed();
  await adult("new");
  const asked = f.asked.sessions.length;
  const page = { about: "Sea stories.", adultsOnly: false, isOpen: true, price: null };
  const release = { freeChapters: 1, freeAfterDays: null, priceCents: 500, chapters: [] };
  for (const [method, path, body, user = "leader"] of [
    ["POST", "/reads", { title: "Emma", timezone: "UTC", price: PRICE }],
    ["PATCH", "/reads/free", { price: PRICE }],
    ["POST", "/reads/draft/publish"],
    ["POST", "/clubs", { name: "Owls", price: PRICE }],
    ["PATCH", "/clubs/free", { price: PRICE }],
    ["POST", "/clubs/free/reads", { bookId: "book_sold", price: PRICE }],
    ["PUT", "/meetings/m1/money", { priceCents: 800 }],
    ["POST", "/meetings/m1/checkout", {}, "reader"],
    ["POST", "/reads/sold/gift", {}, "reader"],
    ["POST", "/reads/sold/give", { amountCents: 500 }, "reader"],
    ["POST", "/me/leader/onboarding", {}, "new"],
    ["PUT", "/writers/me", page],
    ["PUT", "/releases/book_sold/page", release],
    ["POST", "/releases/book_sold/checkout", {}, "reader"],
  ] as [string, string, unknown?, string?][]) {
    const res = await as(user, method, path, body);
    expect(res.status, `${method} ${path}`).toBe(404);
    expect((await json<{ detail: string }>(res)).detail, `${method} ${path}`).toContain(
      "not open on Foxing yet",
    );
  }
  expect(f.asked.sessions).toHaveLength(asked);
  expect(f.asked.accounts).toEqual([]);
  // The same things without a price are as they were.
  expect((await as("leader", "POST", "/reads", { title: "Emma", timezone: "UTC" })).status).toBe(
    201,
  );
  expect((await as("leader", "PATCH", "/reads/free", { price: null })).status).toBe(200);
  expect((await as("leader", "PUT", "/meetings/m1/money", { priceCents: null })).status).toBe(200);
});

it("goes on with what began before: its price, its leader's account, its refunds, and its end", async () => {
  const { f, as, orderId } = await closed();
  // A form sends the price back with whatever else it changes.
  const same = { about: "New words.", price: { ...PRICE, cents: 1000 } };
  expect((await as("leader", "PATCH", "/reads/sold", same)).status).toBe(200);
  expect((await as("leader", "POST", "/me/leader/onboarding")).status).toBe(200);
  expect((await as("leader", "GET", "/reads/sold/earnings")).status).toBe(200);
  expect((await as("leader", "POST", "/reads/sold/cancel")).status).toBe(200);
  expect(f.asked.refunds).toMatchObject([{ paymentIntentId: `pi_${orderId}` }]);
  // Stripe's word on the refund is still taken.
  await f.send("charge.refunded", { id: `ch_pi_${orderId}`, payment_intent: `pi_${orderId}` });
  expect(await orderOf(orderId)).toMatchObject({ status: "refunded" });

  await db().update(schema.clubs).set({ priceCents: 500 }).where(eq(schema.clubs.id, "free"));
  expect((await as("leader", "PATCH", "/reads/free", { price: null })).status).toBe(200);
});
