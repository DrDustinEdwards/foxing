// What the phone apps sell by Apple's and Google's billing besides Plus: the price, the order the app asks for, the store's sale and
// refund as RevenueCat reports them, and the leader's share once the store has paid.
import { type RevenueCatEvent, endPaidTime, handleRevenueCatEvent, schema } from "@foxing/core";
import { storePaysAt, storePriceCents, storeProductCents } from "@foxing/core/billing/config";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  type Fake,
  DAY,
  adult,
  db,
  fakeStripe,
  json,
  orderOf,
  paymentsOf,
  post,
  seatOf,
  seedRead,
  startSeat,
  sweep,
} from "./money";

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
  const res = await post(f, `/reads/${readId}/checkout?store=apple`, user);
  expect(res.status).toBe(200);
  const asked = await json<{ orderId: string; productId: string; url?: string }>(res);
  expect(await report(user, asked.productId)).toBe("done");
  return { ...asked, ref: `tx_${n}` };
}

const after = (days: number) => new Date(storePaysAt(new Date()).getTime() + days * DAY);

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
    await seedRead("r1");
    await adult("ann");
    const res = await post(f, "/reads/r1/checkout?store=apple", "ann");
    const asked = await json<{ orderId: string; productId: string; url?: string }>(res);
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

  it("is paid by the store's sale: a seat, and a payment of what the store pays Foxing", async () => {
    const f = fakeStripe();
    await seedRead("r1");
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
    await seedRead("r1");
    await seedRead("r2");
    await adult("ann");
    const first = await json<{ orderId: string }>(
      await post(f, "/reads/r1/checkout?store=google", "ann"),
    );
    await report("ann", "pay_1149", {
      store: "PLAY_STORE",
      tax_percentage: 0.05,
      commission_percentage: 0.15,
    });
    expect((await paymentsOf(first.orderId))[0]?.amountCents).toBe(919);
    const second = await json<{ orderId: string }>(
      await post(f, "/reads/r2/checkout?store=google", "ann"),
    );
    await report("ann", "pay_1149", {
      store: "PLAY_STORE",
      tax_percentage: null,
      commission_percentage: null,
    });
    expect((await paymentsOf(second.orderId))[0]?.amountCents).toBe(804);
  });

  it("sends the leader 90% of it only once the store has paid, from Foxing's balance", async () => {
    const f = fakeStripe();
    await seedRead("r1");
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
    await seedRead("r1");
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
    await seedRead("r1");
    await adult("ann");
    const { orderId, productId } = await json<{ orderId: string; productId: string }>(
      await post(f, "/reads/r1/checkout?store=apple", "ann"),
    );
    await db()
      .update(schema.orders)
      .set({ status: "expired" })
      .where(eq(schema.orders.id, orderId));
    expect(await report("ann", productId)).toBe("done");
    expect((await orderOf(orderId)).status).toBe("paid");
    expect((await seatOf("r1", "ann")).status).toBe("active");
  });

  it("changes nothing for a sale no order asked for, or a store's test sale", async () => {
    const f = fakeStripe();
    await seedRead("r1");
    await adult("ann");
    expect(await report("ann", "pay_1149")).toBe("ignored");
    const { orderId, productId } = await json<{ orderId: string; productId: string }>(
      await post(f, "/reads/r1/checkout?store=apple", "ann"),
    );
    expect(await report("ann", productId, { environment: "SANDBOX" })).toBe("ignored");
    expect(await report("ann", productId, { store: "PLAY_STORE" })).toBe("ignored");
    expect((await orderOf(orderId)).status).toBe("pending");
  });

  it("ends when the store gives the money back, and the share sent is taken back", async () => {
    const f = fakeStripe();
    await seedRead("r1");
    await adult("ann");
    const { orderId, productId, ref } = await buyInApp(f, "r1", "ann");
    await sweep(f, after(1));
    const refund = { type: "CANCELLATION", cancel_reason: "CUSTOMER_SUPPORT", transaction_id: ref };
    expect(await report("ann", productId, refund)).toBe("done");
    expect((await orderOf(orderId)).status).toBe("refunded");
    expect((await seatOf("r1", "ann")).status).toBe("ended");
    await sweep(f, after(2));
    expect(f.asked.reversals).toHaveLength(1);
    expect(f.asked.reversals[0]).toMatchObject({ amountCents: 879 });
    expect((await paymentsOf(orderId))[0]).toMatchObject({ reversedCents: 879, debtCents: 0 });
  });

  it("sends nothing for a sale the store gave back before it paid", async () => {
    const f = fakeStripe();
    await seedRead("r1");
    await adult("ann");
    const { orderId, productId, ref } = await buyInApp(f, "r1", "ann");
    await report("ann", productId, {
      type: "CANCELLATION",
      cancel_reason: "CUSTOMER_SUPPORT",
      transaction_id: ref,
    });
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
    await seedRead("r1");
    await adult("ann");
    const { orderId } = await buyInApp(f, "r1", "ann");
    for (const who of ["ann", "leader"]) {
      const res = await post(f, `/orders/${orderId}/refund`, who);
      expect(res.status).toBe(409);
      expect(JSON.stringify(await res.json())).toContain("Apple gives the refund");
    }
    expect(f.asked.refunds).toHaveLength(0);
  });
});

describe("a month bought in a phone app", () => {
  it("ends on its date, and the next month bought starts where it stops", async () => {
    const f = fakeStripe();
    await seedRead("r1", { priceKind: "monthly" });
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

describe("what else a phone app sells", () => {
  it("refuses a class, which is paid for on the website", async () => {
    const f = fakeStripe();
    await seedRead("r1", { priceKind: "group" });
    const res = await post(f, "/reads/r1/checkout?store=apple", "leader", { seatCount: 5 });
    expect(res.status).toBe(409);
    expect(await startSeat(f, "r1", "leader", { seatCount: 5 })).toBeTruthy();
  });
});
