// What the phone apps sell by Apple's and Google's billing besides Plus: the price, the order the app asks for, the store's sale and
// refund as RevenueCat reports them, and the leader's share once the store has paid.
import {
  type RevenueCatEvent,
  billing,
  endPaidTime,
  handleRevenueCatEvent,
  schema,
} from "@foxing/core";
import { storePaysAt, storePriceCents, storeProductCents } from "@foxing/core/billing/config";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  type Fake,
  adult,
  call,
  datedChapters,
  fakeStripe,
  orderOf,
  paid,
  paymentsOf,
  post,
  pricedRead,
  startSeat,
  sweep,
} from "./money";
import { callApi, DAY, db, json, seatOf, wipe } from "./test-api";

let n = 0;
/** The store's report of one sale or refund, at Apple's small-business 15% with no tax unless `extra` says otherwise. */
const report = (userId: string, productId: string, extra: Partial<RevenueCatEvent> = {}) =>
  handleRevenueCatEvent(db(), {
    id: `evt_${++n}`,
    type: "NON_RENEWING_PURCHASE",
    environment: "PRODUCTION",
    store: "APP_STORE",
    app_user_id: userId,
    product_id: productId,
    transaction_id: `tx_${n}`,
    event_timestamp_ms: Date.now(),
    price: Number(/\d+$/.exec(productId)?.[0]) / 100,
    tax_percentage: 0,
    commission_percentage: 0.15,
    ...extra,
  });

/** A reader asks for a seat from the iPhone app and the store sells it; returns the order id and the sale's transaction. */
async function buyInApp(f: Fake, readId: string, user: string) {
  const asked = await ask(f, `/reads/${readId}/checkout`, user);
  expect(await report(user, asked.productId)).toBe("done");
  return { ...asked, ref: `tx_${n}` };
}

/** Asks for an order from a phone app without buying it. */
const ask = async (f: Fake, path: string, user: string, body: unknown = {}, store = "apple") => {
  const res = await post(f, `${path}?store=${store}`, user, body);
  expect(res.status).toBe(200);
  return json<{ orderId: string; productId: string; url?: string }>(res);
};

const refunded = (ref: string) =>
  ({ type: "CANCELLATION", cancel_reason: "CUSTOMER_SUPPORT", transaction_id: ref }) as const;

const setOrder = (id: string, values: Partial<typeof schema.orders.$inferInsert>) =>
  db().update(schema.orders).set(values).where(eq(schema.orders.id, id));

/** Ann asks for a seat in read "r1" from the iPhone app, which gives up waiting for the sale. */
async function gaveUp(f: Fake) {
  await pricedRead("r1");
  await adult("ann");
  const asked = await ask(f, "/reads/r1/checkout", "ann");
  await setOrder(asked.orderId, { status: "expired" });
  return asked;
}

const after = (days: number) => new Date(storePaysAt(new Date()).getTime() + days * DAY);

beforeEach(wipe);

describe("the price in the apps", () => {
  it("is the website price less its card fee, over 85%, up to the next step", () => {
    expect(storePriceCents(1000)).toBe(1149);
    expect(storePriceCents(100)).toBe(99);
    expect(storePriceCents(2400)).toBe(2799);
    expect(storePriceCents(1_000_000)).toBeNull();
  });

  it("names one product for each step and no other", () => {
    expect(storeProductCents("pay_1149")).toBe(1149);
    expect(storeProductCents("pay_1150")).toBeNull();
    expect(storeProductCents("app.foxing.plus.monthly")).toBeNull();
    expect(storeProductCents(undefined)).toBeNull();
  });
});

describe("a seat bought in a phone app", () => {
  it("is asked for at the app's price, with a product to buy and no page to open", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    const asked = await ask(f, "/reads/r1/checkout", "ann");
    expect(asked.productId).toBe("pay_1149");
    expect(asked.url).toBeUndefined();
    expect(await orderOf(asked.orderId)).toMatchObject({
      provider: "apple",
      amountCents: 1149,
      status: "pending",
    });
    expect((await seatOf("r1", "ann")).status).toBe("pending_payment");
    expect(f.asked.sessions).toHaveLength(0);
  });

  it("is let go when the buyer closes the store's sheet, so a card can pay, and a sale that still comes counts", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    const asked = await ask(f, "/reads/r1/checkout", "ann");
    expect((await post(f, "/reads/r1/checkout", "ann")).status).toBe(409);
    const res = await post(f, `/orders/${asked.orderId}/cancel`, "ann");
    expect((await json<{ order: object }>(res)).order).toMatchObject({
      status: "expired",
      storeOwesRefund: false,
    });
    expect((await post(f, "/reads/r1/checkout", "ann")).status).toBe(200);
    await report("ann", asked.productId);
    expect((await orderOf(asked.orderId)).status).toBe("paid");
    expect((await seatOf("r1", "ann")).status).toBe("active");
  });

  it("is paid by the store's sale: a seat, and a payment of what the store pays Foxing", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    const { orderId, ref } = await buyInApp(f, "r1", "ann");
    expect(await orderOf(orderId)).toMatchObject({ status: "paid", providerRef: ref });
    expect((await seatOf("r1", "ann")).status).toBe("active");
    const [payment] = await paymentsOf(orderId);
    // $11.49 less Apple's 15%.
    expect(payment).toMatchObject({ amountCents: 977, leaderId: "leader", transferCents: null });
    expect(payment?.payableAt?.getTime()).toBe(storePaysAt(new Date()).getTime());
  });

  it("counts the store's tax, and the most a store keeps when it does not say", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await pricedRead("r2");
    await adult("ann");
    const first = await ask(f, "/reads/r1/checkout", "ann", {}, "google");
    await report("ann", "pay_1149", {
      store: "PLAY_STORE",
      tax_percentage: 0.05,
      commission_percentage: 0.15,
    });
    expect((await paymentsOf(first.orderId))[0]?.amountCents).toBe(919);
    const second = await ask(f, "/reads/r2/checkout", "ann", {}, "google");
    await report("ann", "pay_1149", {
      store: "PLAY_STORE",
      tax_percentage: null,
      commission_percentage: null,
    });
    expect((await paymentsOf(second.orderId))[0]?.amountCents).toBe(804);
  });

  it("sends the leader 90% of it only once the store has paid, from Foxing's balance", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    const { orderId } = await buyInApp(f, "r1", "ann");
    await sweep(f);
    await sweep(f, after(-1));
    expect(f.asked.transfers).toHaveLength(0);
    expect((await paymentsOf(orderId))[0]?.settledAt).toBeNull();
    await sweep(f, after(1));
    expect(f.asked.transfers).toHaveLength(1);
    expect(f.asked.transfers[0]).toMatchObject({
      accountId: "acct_leader",
      amountCents: 879,
      chargeId: null,
    });
    expect((await paymentsOf(orderId))[0]).toMatchObject({
      transferCents: 879,
      feeCents: 98,
      cardFeeCents: 0,
    });
    await sweep(f, after(2));
    expect(f.asked.transfers).toHaveLength(1);
  });

  it("is written once when the store reports the sale twice, by either id", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    const { orderId, productId, ref } = await buyInApp(f, "r1", "ann");
    expect(await report("ann", productId, { transaction_id: ref })).toBe("ignored");
    expect(await report("ann", productId, { id: `evt_${n - 1}`, transaction_id: ref })).toBe(
      "duplicate",
    );
    expect(await paymentsOf(orderId)).toHaveLength(1);
  });

  it("still seats a reader whose sale comes after the app gave up waiting", async () => {
    const f = fakeStripe();
    const { orderId, productId } = await gaveUp(f);
    expect(await report("ann", productId)).toBe("done");
    expect((await orderOf(orderId)).status).toBe("paid");
    expect((await seatOf("r1", "ann")).status).toBe("active");
  });

  it("changes nothing for a sale no order asked for, or a store's test sale", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    // Written down, so its refund, which the buyer asks the store for, is not waited on forever.
    expect(await report("ann", "pay_1149")).toBe("done");
    expect(await report("ann", "pay_1149", refunded(`tx_${n}`))).toBe("ignored");
    const { orderId, productId } = await ask(f, "/reads/r1/checkout", "ann");
    expect(await report("ann", productId, { environment: "SANDBOX" })).toBe("ignored");
    // The other store's sale matches no order of that store.
    expect(await report("ann", productId, { store: "PLAY_STORE" })).toBe("done");
    expect((await orderOf(orderId)).status).toBe("pending");
  });

  it("ends when the store gives the money back, and the share sent is taken back", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    const { orderId, productId, ref } = await buyInApp(f, "r1", "ann");
    await sweep(f, after(1));
    expect(await report("ann", productId, refunded(ref))).toBe("done");
    expect((await orderOf(orderId)).status).toBe("refunded");
    expect((await seatOf("r1", "ann")).status).toBe("ended");
    await sweep(f, after(2));
    expect(f.asked.reversals).toHaveLength(1);
    expect(f.asked.reversals[0]).toMatchObject({ amountCents: 879 });
    expect((await paymentsOf(orderId))[0]).toMatchObject({ reversedCents: 879, debtCents: 0 });
  });

  it("sends nothing for a sale the store gave back before it paid", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    const { orderId, productId, ref } = await buyInApp(f, "r1", "ann");
    await report("ann", productId, refunded(ref));
    await sweep(f, after(1));
    await sweep(f, after(2));
    expect(f.asked.transfers).toHaveLength(0);
    // The share never sent is the share given back: the leader owes nothing, and their next sale is sent whole.
    expect((await paymentsOf(orderId))[0]).toMatchObject({ transferCents: 0, debtCents: 879 });
    await adult("bob");
    await buyInApp(f, "r1", "bob");
    await sweep(f, after(40));
    expect(f.asked.transfers.map((t) => t.amountCents)).toEqual([879]);
  });

  it("cannot be refunded by Foxing: the store gives it back", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    const { orderId } = await buyInApp(f, "r1", "ann");
    for (const who of ["ann", "leader"]) {
      const res = await post(f, `/orders/${orderId}/refund`, who);
      expect(res.status).toBe(409);
      expect(JSON.stringify(await res.json())).toContain("Apple gives the refund");
    }
    expect(f.asked.refunds).toHaveLength(0);
  });

  it("is ended by a canceled read, which sends its buyer to the store and its leader nothing", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    const { orderId } = await buyInApp(f, "r1", "ann");
    expect((await post(f, "/reads/r1/cancel", "leader")).status).toBe(200);
    expect((await orderOf(orderId)).status).toBe("expired");
    expect((await paymentsOf(orderId))[0].leaderId).toBeNull();
    const notices = (await db().select().from(schema.notifications)).filter(
      (notice) => notice.userId === "ann" && notice.type === "money_back",
    );
    expect(notices).toMatchObject([{ title: "You can ask for your money back" }]);
    await sweep(f, after(2));
    expect(f.asked.transfers).toHaveLength(0);
  });

  it("stays when its leader finishes the read owing only a share, until the store gives it back", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { selfPaced: true });
    await datedChapters("r1", 4, 0);
    await adult("ann");
    const { orderId, productId, ref } = await buyInApp(f, "r1", "ann");
    await db()
      .insert(schema.readThroughs)
      .values({ id: "rt", userId: "ann", bookId: "book_r1", startedAt: new Date(1) });
    await db()
      .insert(schema.readerChapters)
      .values(
        [0, 1, 2].map((i) => ({
          readThroughId: "rt",
          userId: "ann",
          bookId: "book_r1",
          chapterId: `r1_ch${i}`,
          finishedAt: new Date(Date.now() + DAY),
          source: "done",
        })),
      );
    expect((await post(f, "/reads/r1/finish", "leader")).status).toBe(200);
    expect((await orderOf(orderId)).status).toBe("paid");
    expect((await seatOf("r1", "ann")).status).toBe("active");
    const told = await db()
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.dedupeKey, `ask_store:${orderId}`));
    expect(told).toHaveLength(1);
    await report("ann", productId, refunded(ref));
    expect((await seatOf("r1", "ann")).status).toBe("ended");
  });
});

describe("a month bought in a phone app", () => {
  it("ends on its date, and the next month bought starts where it stops", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceKind: "monthly" });
    await adult("ann");
    const first = await buyInApp(f, "r1", "ann");
    const end = (await orderOf(first.orderId)).periodEnd?.getTime() ?? 0;
    expect(Math.round((end - Date.now()) / DAY)).toBe(30);
    expect((await orderOf(first.orderId)).endsAtPeriodEnd).toBe(true);
    expect(f.asked.sessions).toHaveLength(0);
    // Seated already: the web's renewing seat is refused a second checkout, the app's is sold its next month.
    expect((await post(f, "/reads/r1/checkout", "ann")).status).toBe(409);
    const second = await buyInApp(f, "r1", "ann");
    expect((await orderOf(second.orderId)).periodEnd?.getTime()).toBe(end + 30 * DAY);
    expect(await endPaidTime(db(), new Date(end + DAY))).toBe(1);
    expect((await orderOf(first.orderId)).status).not.toBe("paid");
    expect((await seatOf("r1", "ann")).status).toBe("active");
    expect(await endPaidTime(db(), new Date(end + 31 * DAY))).toBe(1);
    expect((await seatOf("r1", "ann")).status).toBe("ended");
  });
});

describe("which order a sale pays", () => {
  it("pays the order the app asked about last, not the newest made", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await pricedRead("r2");
    await adult("ann");
    const first = await ask(f, "/reads/r1/checkout", "ann");
    const second = await ask(f, "/reads/r2/checkout", "ann");
    await setOrder(first.orderId, { updatedAt: new Date(Date.now() - 120_000) });
    await setOrder(second.orderId, { updatedAt: new Date(Date.now() - 60_000) });
    expect((await ask(f, "/reads/r1/checkout", "ann")).orderId).toBe(first.orderId);
    await report("ann", first.productId);
    expect((await orderOf(first.orderId)).status).toBe("paid");
    expect((await orderOf(second.orderId)).status).toBe("pending");
  });

  it("pays the order the app named, whichever was asked about last", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await pricedRead("r2");
    await adult("ann");
    const named = await ask(f, "/reads/r1/checkout", "ann");
    const latest = await ask(f, "/reads/r2/checkout", "ann");
    await setOrder(named.orderId, { updatedAt: new Date(Date.now() - 60_000) });
    const says = (value: string) => ({ subscriber_attributes: { order_id: { value } } });
    await report("ann", named.productId, says(named.orderId));
    expect((await orderOf(named.orderId)).status).toBe("paid");
    expect((await orderOf(latest.orderId)).status).toBe("pending");
    // A name already paid for, or not the buyer's, falls back to the one still open.
    await report("ann", latest.productId, says(named.orderId));
    expect((await orderOf(latest.orderId)).status).toBe("paid");
  });

  it("pays an open order before one that was closed", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await pricedRead("r2");
    await adult("ann");
    const open = await ask(f, "/reads/r1/checkout", "ann");
    const closed = await ask(f, "/reads/r2/checkout", "ann");
    await setOrder(closed.orderId, { status: "expired" });
    await report("ann", open.productId);
    expect((await orderOf(open.orderId)).status).toBe("paid");
    expect((await orderOf(closed.orderId)).status).toBe("expired");
  });

  it("gives two sales handled at once an order each", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await pricedRead("r2");
    await adult("ann");
    const one = await ask(f, "/reads/r1/checkout", "ann");
    const two = await ask(f, "/reads/r2/checkout", "ann");
    const both = await Promise.allSettled([
      report("ann", one.productId),
      report("ann", one.productId),
    ]);
    const lost = both.findIndex((r) => r.status === "rejected");
    // When both reach for the same order one is refused, and the store sends it again.
    if (lost >= 0)
      expect(
        await report("ann", one.productId, {
          id: `evt_${n - 1 + lost}`,
          transaction_id: `tx_${n - 1 + lost}`,
        }),
      ).toBe("done");
    for (const { orderId } of [one, two]) {
      expect((await orderOf(orderId)).status).toBe("paid");
      expect(await paymentsOf(orderId)).toHaveLength(1);
    }
  });

  it("makes a refund heard of before its sale wait for it", async () => {
    await adult("ann");
    const f = fakeStripe();
    await pricedRead("r1");
    const { orderId, productId } = await ask(f, "/reads/r1/checkout", "ann");
    const early = refunded(`tx_${n + 2}`);
    await expect(report("ann", productId, early)).rejects.toThrow(/before its sale/);
    await report("ann", productId);
    expect(await report("ann", productId, early)).toBe("done");
    expect((await orderOf(orderId)).status).toBe("refunded");
  });

  it("closes the card checkout opened since for the same seat", async () => {
    const f = fakeStripe();
    const { orderId, productId } = await gaveUp(f);
    const card = await startSeat(f, "r1", "ann");
    expect(await report("ann", productId)).toBe("done");
    expect((await orderOf(orderId)).status).toBe("paid");
    expect((await orderOf(card)).status).toBe("expired");
  });

  it("keeps closed an order for a read canceled since, and sends its leader nothing", async () => {
    const f = fakeStripe();
    const { orderId, productId } = await gaveUp(f);
    await db()
      .update(schema.clubs)
      .set({ cancelledAt: new Date() })
      .where(eq(schema.clubs.id, "r1"));
    expect(await report("ann", productId)).toBe("done");
    expect(await orderOf(orderId)).toMatchObject({ status: "expired", providerRef: `tx_${n}` });
    // The buyer finds it among their orders, with word that the store owes them.
    const mine = await json<{ orders: { id: string; storeOwesRefund: boolean }[] }>(
      await callApi(f.api, "/orders", { user: "ann" }),
    );
    expect(mine.orders).toMatchObject([{ id: orderId, storeOwesRefund: true }]);
    expect(await paymentsOf(orderId)).toHaveLength(1);
    expect((await seatOf("r1", "ann")).status).not.toBe("active");
    await sweep(f, after(1));
    await sweep(f, after(2));
    expect(f.asked.transfers).toHaveLength(0);
    expect(f.asked.refunds).toHaveLength(0);
    // No job takes it up, and the leader's earnings do not count it.
    expect((await paymentsOf(orderId))[0]).toMatchObject({ triedAt: null, leaderId: null });
    const earnings = await json<{ grossCents: number }>(
      await call(f, "GET", "/reads/r1/earnings", "leader"),
    );
    expect(earnings.grossCents).toBe(0);
  });

  it("keeps closed an order for a seat whose price was taken away since", async () => {
    const asked = await gaveUp(fakeStripe());
    await db().update(schema.clubs).set({ priceCents: null });
    await report("ann", asked.productId);
    expect((await orderOf(asked.orderId)).status).toBe("expired");
    expect((await seatOf("r1", "ann")).status).not.toBe("active");
  });

  it("keeps closed an order for a seat its buyer has since paid for by card", async () => {
    const f = fakeStripe();
    const { orderId, productId } = await gaveUp(f);
    await paid(f, await startSeat(f, "r1", "ann"));
    await report("ann", productId);
    expect((await orderOf(orderId)).status).toBe("expired");
    expect((await seatOf("r1", "ann")).status).toBe("active");
  });

  it("keeps closed an order whose club is gone", async () => {
    const f = fakeStripe();
    const { orderId, productId } = await gaveUp(f);
    await db().delete(schema.clubs).where(eq(schema.clubs.id, "r1"));
    await report("ann", productId);
    expect((await orderOf(orderId)).status).toBe("expired");
  });

  it("still sells a self-paced read its leader has finished", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { selfPaced: true, finishedAt: new Date() });
    await adult("ann");
    const { orderId } = await buyInApp(f, "r1", "ann");
    expect((await orderOf(orderId)).status).toBe("paid");
    expect((await seatOf("r1", "ann")).status).toBe("active");
  });

  it("gives no seat to a reader their store has since said is under 18", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    const { orderId, productId } = await ask(f, "/reads/r1/checkout", "ann");
    await db()
      .update(schema.profiles)
      .set({ storeUnder18At: new Date() })
      .where(eq(schema.profiles.id, "ann"));
    await report("ann", productId);
    expect((await orderOf(orderId)).status).toBe("expired");
    expect((await seatOf("r1", "ann")).status).not.toBe("active");
  });
});

describe("the store's money at Stripe", () => {
  it("finds the transfer already made when the job runs again another day", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    const { orderId } = await buyInApp(f, "r1", "ann");
    await sweep(f, after(1));
    await db()
      .update(schema.orderPayments)
      .set({ settledAt: null, stripeTransferId: null })
      .where(eq(schema.orderPayments.orderId, orderId));
    await sweep(f, after(3));
    expect(f.asked.transfers).toHaveLength(1);
    expect((await paymentsOf(orderId))[0]?.stripeTransferId).toBe("tr_1");
  });

  it("asks under a new key each day, since Stripe repeats a refusal for want of balance", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    await buyInApp(f, "r1", "ann");
    const keys: string[] = [];
    const { createTransfer } = f.client;
    f.client.createTransfer = async (a) => {
      keys.push(a.idempotencyKey);
      if (keys.length === 1)
        throw new billing.StripeError(400, "balance_insufficient", "POST transfers");
      return createTransfer(a);
    };
    await sweep(f, after(1));
    expect(f.asked.transfers).toHaveLength(0);
    await sweep(f, after(2));
    expect(f.asked.transfers).toHaveLength(1);
    // The same payment, asked for again.
    const [first, second] = keys.map((key) => key.split(":"));
    expect(second.slice(0, 2)).toEqual(first.slice(0, 2));
    expect(second[2]).not.toBe(first[2]);
  });

  it("waits for a leader Stripe has not enabled", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    await buyInApp(f, "r1", "ann");
    await db().update(schema.leaderAccounts).set({ status: "restricted" });
    await sweep(f, after(1));
    expect(f.asked.transfers).toHaveLength(0);
    await db().update(schema.leaderAccounts).set({ status: "enabled" });
    await sweep(f, after(2));
    expect(f.asked.transfers).toHaveLength(1);
  });
});

describe("what a store order shows", () => {
  it("offers no refund from Foxing, and refuses a store it does not know", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    const { orderId } = await buyInApp(f, "r1", "ann");
    const { order } = await json<{ order: { refundableCents: number } }>(
      await call(f, "GET", `/orders/${orderId}`, "ann"),
    );
    expect(order.refundableCents).toBe(0);
    expect((await post(f, "/reads/r1/checkout?store=Apple", "ann")).status).toBe(422);
  });
});

describe("months bought ahead", () => {
  it("are sold to a seated reader where the leader approves each one", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceKind: "monthly", memberApproval: true });
    await adult("ann");
    await db()
      .insert(schema.clubMembers)
      .values({ clubId: "r1", userId: "ann", status: "invited" });
    await buyInApp(f, "r1", "ann");
    expect((await post(f, "/reads/r1/checkout?store=apple", "ann")).status).toBe(200);
  });

  it("count as one seat, and lose a month when the store gives an earlier one back", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceKind: "monthly" });
    await adult("ann");
    const first = await buyInApp(f, "r1", "ann");
    const second = await buyInApp(f, "r1", "ann");
    const earnings = await json<{ paidSeats: number }>(
      await call(f, "GET", "/reads/r1/earnings", "leader"),
    );
    expect(earnings.paidSeats).toBe(1);
    const end = (await orderOf(second.orderId)).periodEnd?.getTime() ?? 0;
    // A month Bob was given is a seat too, and its refund takes no time from Ann's.
    await adult("bob");
    const gift = await ask(f, "/reads/r1/gift", "ann");
    await report("ann", gift.productId);
    const giftRef = `tx_${n}`;
    const code = (await orderOf(gift.orderId)).giftCode;
    expect((await post(f, `/gifts/${code}/claim`, "bob")).status).toBe(200);
    expect(
      (await json<{ paidSeats: number }>(await call(f, "GET", "/reads/r1/earnings", "leader")))
        .paidSeats,
    ).toBe(2);
    await report("ann", gift.productId, refunded(giftRef));
    expect((await orderOf(second.orderId)).periodEnd?.getTime()).toBe(end);
    // The first month had all but a moment of its 30 days left.
    const moved = async () => end - ((await orderOf(second.orderId)).periodEnd?.getTime() ?? 0);
    await report("ann", first.productId, refunded(first.ref));
    const took = await moved();
    expect(Math.abs(took - 30 * DAY)).toBeLessThan(60_000);
    expect((await seatOf("r1", "ann")).status).toBe("active");
    // Told twice, it takes one month.
    await report("ann", first.productId, refunded(first.ref));
    expect(await moved()).toBe(took);
  });

  it("keep their time when a month that had already run out is given back", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceKind: "monthly" });
    await adult("ann");
    const old = await buyInApp(f, "r1", "ann");
    await setOrder(old.orderId, { periodEnd: new Date(Date.now() - 20 * DAY) });
    await endPaidTime(db());
    const fresh = await buyInApp(f, "r1", "ann");
    const end = (await orderOf(fresh.orderId)).periodEnd?.getTime();
    await report("ann", old.productId, refunded(old.ref));
    expect((await orderOf(fresh.orderId)).periodEnd?.getTime()).toBe(end);
    expect((await seatOf("r1", "ann")).status).toBe("active");
  });
});

describe("what else a phone app sells", () => {
  const member = (userId: string) =>
    db()
      .insert(schema.clubMembers)
      .values({ clubId: "r1", userId, status: "active", joinedAt: new Date() });
  const meeting = (values: Partial<typeof schema.clubMeetings.$inferInsert> = {}) =>
    db()
      .insert(schema.clubMeetings)
      .values({
        id: "m1",
        clubId: "r1",
        createdBy: "leader",
        title: "Talk",
        meetingDate: new Date(Date.now() + 7 * DAY),
        priceCents: 1000,
        ...values,
      });

  it("sells a ticket to an online meeting, from one store at a time", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceCents: null, priceKind: null });
    await adult("ann");
    await member("ann");
    await meeting();
    const asked = await ask(f, "/meetings/m1/checkout", "ann");
    expect(asked.productId).toBe("pay_1149");
    expect((await post(f, "/meetings/m1/checkout?store=google", "ann")).status).toBe(409);
    expect((await post(f, "/meetings/m1/checkout", "ann")).status).toBe(409);
    // Bought before the meeting began, though the store's word of it comes after.
    await db()
      .update(schema.clubMeetings)
      .set({ meetingDate: new Date(Date.now() - 1000) })
      .where(eq(schema.clubMeetings.id, "m1"));
    await report("ann", asked.productId, { purchased_at_ms: Date.now() - 60_000 });
    expect(await orderOf(asked.orderId)).toMatchObject({ status: "paid", kind: "ticket" });
    const [rsvp] = await db()
      .select()
      .from(schema.clubMeetingRsvps)
      .where(
        and(eq(schema.clubMeetingRsvps.meetingId, "m1"), eq(schema.clubMeetingRsvps.userId, "ann")),
      );
    expect(rsvp?.status).toBe("going");
  });

  it("leaves a meeting in a place, and a shared cost, to the website", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceCents: null, priceKind: null });
    await adult("ann");
    await member("ann");
    await meeting({ meetingType: "in_person" });
    await meeting({ id: "m2", priceCents: 500, costCents: 5000 });
    for (const id of ["m1", "m2"])
      expect((await post(f, `/meetings/${id}/checkout?store=apple`, "ann")).status).toBe(409);
  });

  it("sells a gift at the app's price and a donation at a step", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    await member("ann");
    const gift = await ask(f, "/reads/r1/gift", "ann");
    expect(gift.productId).toBe("pay_1149");
    await report("ann", gift.productId);
    expect(await orderOf(gift.orderId)).toMatchObject({ status: "paid", kind: "gift" });
    expect((await post(f, "/reads/r1/give?store=apple", "ann", { amountCents: 500 })).status).toBe(
      422,
    );
    // A donation's sale leaves the buyer's open seat checkout alone.
    await adult("bob");
    const seat = await ask(f, "/reads/r1/checkout", "bob");
    const give = await ask(f, "/reads/r1/give", "ann", { amountCents: 499 });
    expect(give.productId).toBe("pay_499");
    await report("ann", give.productId);
    expect((await orderOf(seat.orderId)).status).toBe("pending");
    expect((await paymentsOf(give.orderId))[0]?.amountCents).toBe(424);
    // Asked again for the same open donation: the same order.
    const again = await ask(f, "/reads/r1/give", "ann", { amountCents: 499 });
    expect((await ask(f, "/reads/r1/give", "ann", { amountCents: 499 })).orderId).toBe(
      again.orderId,
    );
    expect(again.orderId).not.toBe(give.orderId);
  });
});
