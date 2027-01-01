// Sales tax sits on top of a payment and is nobody's share: what a leader earns, what is refunded, and what Stripe is asked for.
import { orderEvents, schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  adult,
  call,
  fakeStripe,
  invoice,
  orderOf,
  paid,
  paymentsOf,
  post,
  pricedRead,
  startSeat,
  sweep,
} from "./money";
import { db, json, seatOf, wipe } from "./test-api";

/** Ann's $10 seat in Austin: $10.83 on her card. */
async function taxedSeat() {
  const f = fakeStripe();
  await pricedRead("r1");
  await adult("ann");
  const orderId = await startSeat(f, "r1", "ann");
  await paid(f, orderId, { total_details: { amount_tax: 83 } });
  await sweep(f);
  return { f, orderId, intent: `pi_${orderId}` };
}

beforeEach(wipe);

describe("a payment with sales tax", () => {
  it("shares the price, not the tax", async () => {
    const { f, orderId } = await taxedSeat();
    expect((await paymentsOf(orderId))[0]).toMatchObject({
      amountCents: 1000,
      taxCents: 83,
      transferCents: 846,
      feeCents: 95,
    });
    expect(f.asked.sessions[0].line).toMatchObject({ amountCents: 1000, taxCode: "txcd_50010005" });
  });

  it("is refunded with its tax, and only the price counts as given back", async () => {
    const { f, orderId } = await taxedSeat();
    // What the button says is what goes back to the card.
    const { order } = await json<{ order: { refundableCents: number } }>(
      await call(f, "GET", `/orders/${orderId}`, "ann"),
    );
    expect(order.refundableCents).toBe(1083);
    // And so is what the leader is told before they cancel the read.
    const due = await call(f, "GET", "/reads/r1/refunds?why=canceled", "leader");
    expect(await json(due)).toEqual({ cents: 1083, inApp: false });
    expect((await post(f, `/orders/${orderId}/refund`, "ann")).status).toBe(200);
    expect(f.set.refunded.get(`pi_${orderId}`)).toBe(1083);
    expect((await paymentsOf(orderId))[0].refundedCents).toBe(1000);
    expect(await orderOf(orderId)).toMatchObject({ status: "refunded", refundedCents: 1000 });
    // The buyer is shown what went back to the card, tax and all.
    const seen = await json<{ order: { refundedCents: number } }>(
      await call(f, "GET", `/orders/${orderId}`, "ann"),
    );
    expect(seen.order.refundedCents).toBe(1083);
    expect((await seatOf("r1", "ann")).status).toBe("ended");
    await sweep(f);
    expect(f.asked.reversals[0]).toMatchObject({ amountCents: 846 });
    // Stripe's own event says $10.83, and the nightly compare reads the same: neither changes anything.
    await f.send("charge.refunded", { payment_intent: `pi_${orderId}`, amount_refunded: 1083 });
    expect((await paymentsOf(orderId))[0].refundedCents).toBe(1000);
    expect(await orderEvents.compareWithStripe(f.m)).toMatchObject({ corrected: 0 });
  });

  it("counts a part given back in Stripe without its tax", async () => {
    const { f, orderId, intent } = await taxedSeat();
    await f.send("charge.refunded", { payment_intent: intent, amount_refunded: 271 });
    expect((await paymentsOf(orderId))[0].refundedCents).toBe(250);
    expect((await orderOf(orderId)).status).toBe("paid");
    // The leader gives back the rest: the two refunds come to the whole charge.
    f.set.refunded.set(intent, 271);
    expect((await post(f, `/orders/${orderId}/refund`, "leader")).status).toBe(200);
    expect(f.set.refunded.get(intent)).toBe(1083);
    expect((await orderOf(orderId)).status).toBe("refunded");
  });

  it("is given back whole after a dashboard refund that split a cent of tax another way", async () => {
    const { f, orderId, intent } = await taxedSeat();
    // Seven cents is six before tax, which is six again with it: 1077 more would be a cent over what is left.
    f.set.refunded.set(intent, 7);
    await f.send("charge.refunded", { payment_intent: intent, amount_refunded: 7 });
    expect((await paymentsOf(orderId))[0].refundedCents).toBe(6);
    expect((await post(f, `/orders/${orderId}/refund`, "leader")).status).toBe(200);
    expect(f.asked.refunds[0].amountCents).toBeNull();
    expect(f.set.refunded.get(intent)).toBe(1083);
    expect((await orderOf(orderId)).status).toBe("refunded");
  });

  it("is all given back when its buyer wins a dispute for all of it", async () => {
    const { f, orderId, intent } = await taxedSeat();
    const dispute = { id: "dp_1", payment_intent: intent, amount: 1083 };
    await f.send("charge.dispute.created", { ...dispute, status: "needs_response" });
    expect((await paymentsOf(orderId))[0].disputedCents).toBe(1000);
    await f.send("charge.dispute.closed", { ...dispute, status: "lost" });
    expect((await paymentsOf(orderId))[0].refundedCents).toBe(1000);
    expect((await orderOf(orderId)).status).toBe("refunded");
  });

  it("goes back whole when it bought nothing", async () => {
    const f = fakeStripe();
    await pricedRead("r1");
    await adult("ann");
    const orderId = await startSeat(f, "r1", "ann");
    await db()
      .update(schema.orders)
      .set({ status: "expired" })
      .where(eq(schema.orders.id, orderId));
    await paid(f, orderId, { total_details: { amount_tax: 83 } });
    await sweep(f);
    expect(f.set.refunded.get(`pi_${orderId}`)).toBe(1083);
    expect((await orderOf(orderId)).status).toBe("refunded");
  });

  it("is written down without its tax when it comes as an invoice", async () => {
    const f = fakeStripe();
    await pricedRead("r1", { priceKind: "monthly" });
    await adult("ann");
    const orderId = await startSeat(f, "r1", "ann");
    await invoice(f, "in_1", {
      orderId,
      amount_paid: 1083,
      total_taxes: [{ amount: 63 }, { amount: 20 }],
    });
    await sweep(f);
    expect((await paymentsOf(orderId))[0]).toMatchObject({
      amountCents: 1000,
      taxCents: 83,
      transferCents: 846,
    });
  });
});
