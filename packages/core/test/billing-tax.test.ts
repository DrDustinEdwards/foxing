import { afterEach, describe, expect, it, vi } from "vitest";
import { beforeTax, taxCode, withTax } from "../src/billing";
import { createStripeBilling } from "../src/billing/client";

describe("sales tax on top of a price", () => {
  it("goes on and comes off without losing a cent, for any part of a payment", () => {
    for (const p of [
      { amountCents: 1000, taxCents: 83 },
      { amountCents: 799, taxCents: 53 },
      { amountCents: 101, taxCents: 8 },
      { amountCents: 1000, taxCents: 0 },
    ]) {
      expect(withTax(p, p.amountCents)).toBe(p.amountCents + p.taxCents);
      for (let cents = 0; cents <= p.amountCents; cents++)
        expect(beforeTax(p, withTax(p, cents))).toBe(cents);
    }
  });
});

describe("what Stripe is asked for", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** What a client with tax on or off sends for one checkout by a new reader, one by a known one, and a school's invoice. */
  async function sent(tax: boolean) {
    const bodies: Record<string, string>[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      bodies.push(Object.fromEntries(new URLSearchParams(String(init.body))));
      return Response.json({ id: "x_1", url: "https://s", hosted_invoice_url: "https://i" });
    });
    const client = createStripeBilling({
      secretKey: "rk_test",
      webhookSecrets: ["whsec_main"],
      prices: { monthly: "price_m", annual: "price_a" },
      tax,
    });
    const sold = { orderId: "o_1", taxCode: "txcd_1", amountCents: 1000, currency: "usd" };
    for (const existingCustomerId of [null, "cus_1"])
      await client.createCheckoutSession({
        orderId: "o_1",
        line: { ...sold, name: "Seat in Emma", interval: null },
        quantity: 1,
        trialDays: null,
        customerEmail: "reader@example.com",
        clientReferenceId: "user_1",
        existingCustomerId,
        successUrl: "https://foxing.app/ok",
        cancelUrl: "https://foxing.app/back",
        refunds: "You can get your money back for 7 days.",
        idempotencyKey: "checkout:o_1",
        expiresAt: 1_900_000_000,
      });
    await client.createInvoice({
      ...sold,
      payerName: "Lincoln High",
      payerEmail: "office@lincoln.example",
      payerZip: "78701",
      description: "20 seats",
      daysUntilDue: 30,
      idempotencyKey: "invoice:o_1",
    });
    return bodies;
  }

  it("adds tax on top by the address typed at the checkout, and by a school's ZIP code", async () => {
    const [first, known, customer, invoice, item] = await sent(true);
    expect(known).toMatchObject({
      "automatic_tax[enabled]": "true",
      "customer_update[address]": "auto",
      "line_items[0][price_data][tax_behavior]": "exclusive",
      "line_items[0][price_data][product_data][tax_code]": "txcd_1",
    });
    expect(first["automatic_tax[enabled]"]).toBe("true");
    // Stripe refuses an address update with no customer to update.
    expect(first).not.toHaveProperty("customer_update[address]");
    expect(customer["address[postal_code]"]).toBe("78701");
    expect(invoice["automatic_tax[enabled]"]).toBe("true");
    expect(item).toMatchObject({ tax_behavior: "exclusive", tax_code: "txcd_1" });
  });

  it("asks for no tax before Stripe Tax is set up, which Stripe would refuse", async () => {
    for (const body of await sent(false)) {
      expect(body).not.toHaveProperty("automatic_tax[enabled]");
      expect(body).not.toHaveProperty("customer_update[address]");
    }
  });
});

describe("what Stripe calls each thing sold", () => {
  it("sells a writer's membership and ebook as digital books, and support as a gift of money", () => {
    expect(taxCode("seat", true)).toBe("txcd_10302002");
    expect(taxCode("gift", true)).toBe("txcd_10302002");
    expect(taxCode("book", true)).toBe("txcd_10302000");
    expect(taxCode("give", true)).toBe("txcd_90000001");
    expect(taxCode("ticket", true)).toBe("txcd_50010005");
    expect(taxCode("seat")).toBe("txcd_50010005");
  });
});
