// The shop: what is charged comes from Printful, and a paid checkout is ordered from Printful once.
import { createExecutionContext, env } from "cloudflare:test";
import { hmacSha256Hex } from "@dustinedwards/site-runtime/encoding";
import { shop } from "@foxing/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../workers/app";

type Sent = { method: string; url: string; body: unknown };

function fakeVendors(answers: Record<string, unknown>) {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const url = String(input);
    const body =
      typeof init.body === "string"
        ? JSON.parse(init.body)
        : init.body
          ? Object.fromEntries(init.body as URLSearchParams)
          : null;
    sent.push({ method, url, body });
    const key = `${method} ${new URL(url).pathname}`;
    const found = Object.entries(answers).find(([k]) => key.startsWith(k));
    return found ? Response.json(found[1]) : new Response("{}", { status: 404 });
  });
  return sent;
}

afterEach(() => vi.unstubAllGlobals());

const open = { PRINTFUL_TOKEN: "pf", STRIPE_SECRET_KEY: "rk", STRIPE_WEBHOOK_SECRET: "wh" };
const settings = { printfulToken: "pf", stripeSecretKey: "rk", tax: false };
const product = {
  result: {
    sync_product: { id: 7, name: "Adventure: Sectional tee", thumbnail_url: null },
    sync_variants: [
      { id: 70, name: "Tee / M", size: "M", color: "Navy", retail_price: "24.00", currency: "USD" },
      { id: 71, name: "Tee / L", size: "L", color: "Navy", retail_price: null, currency: "USD" },
    ],
  },
};
const session = {
  id: "cs_test_1",
  payment_status: "paid",
  metadata: { shop_variant: "70", shop_quantity: "2" },
  customer_details: { email: "buyer@example.com" },
  collected_information: {
    shipping_details: {
      name: "A Reader",
      address: {
        line1: "1 Main St",
        city: "Austin",
        state: "TX",
        country: "US",
        postal_code: "78701",
      },
    },
  },
};

const postJson = (
  path: string,
  body: string,
  secrets: Record<string, string>,
  headers: Record<string, string> = {},
) =>
  worker.fetch(
    new Request(`https://foxing.app/api/v1${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://foxing.app", ...headers },
      body,
    }),
    { ...env, ...secrets } as unknown as Env,
    createExecutionContext(),
  );

describe("shop", () => {
  it("answers shop.foxing.app by sending the visitor to foxing.app/shop", async () => {
    const to = async (path: string) => {
      const request = new Request(`https://shop.foxing.app${path}`);
      const response = await worker.fetch(request, env as unknown as Env, createExecutionContext());
      return [response.status, response.headers.get("Location")];
    };
    expect(await to("/")).toEqual([301, "https://foxing.app/shop"]);
    expect(await to("/adventure?a=1")).toEqual([301, "https://foxing.app/shop/adventure?a=1"]);
    expect(await to("/shop/item/7")).toEqual([301, "https://foxing.app/shop/item/7"]);
  });

  it("is closed until Printful and Stripe are set", () => {
    for (const secret of Object.keys(open))
      expect(shop.shopSettings({ ...open, [secret]: undefined }), secret).toBeNull();
    expect(shop.shopSettings(open)).toEqual(settings);
  });

  it("shelves by the name's theme and offers only priced variants", async () => {
    fakeVendors({ "GET /store/products/7": product });
    const found = await shop.getProduct("pf", 7);
    expect(found).toMatchObject({ name: "Sectional tee", theme: "adventure" });
    expect(found?.variants).toEqual([{ id: 70, label: "Navy, M", priceCents: 2400, image: null }]);
    expect(await shop.getProduct("pf", 8)).toBeNull();
  });

  it("charges Printful's price, and refuses a variant that is not for sale", async () => {
    const sent = fakeVendors({
      "GET /store/products/7": product,
      "POST /v1/checkout/sessions": { url: "https://stripe.test/pay" },
    });
    const wanted = { productId: 7, variantId: 70, quantity: 2 };
    expect(await shop.startShopCheckout(settings, wanted, "https://foxing.app")).toEqual({
      url: "https://stripe.test/pay",
    });
    expect(sent.at(-1)?.body).toMatchObject({
      "allowed_payment_method_types[0]": "card",
      "line_items[0][price_data][product_data][tax_code]": "txcd_99999999",
      "shipping_options[0][shipping_rate_data][tax_code]": "txcd_92010001",
      "line_items[0][price_data][unit_amount]": "2400",
      "line_items[0][quantity]": "2",
      "shipping_options[0][shipping_rate_data][fixed_amount][amount]": "599",
      "metadata[shop_variant]": "70",
      "metadata[shop_quantity]": "2",
      "shipping_address_collection[allowed_countries][0]": "US",
    });
    expect(await shop.startShopCheckout(settings, { ...wanted, variantId: 71 }, "x")).toBeNull();
  });

  it("orders a paid checkout from Printful", async () => {
    const sent = fakeVendors({ "POST /orders": { result: {} } });
    await shop.fulfill("pf", session);
    expect(sent.at(-1)).toMatchObject({
      url: "https://api.printful.com/orders?confirm=true",
      body: {
        recipient: { name: "A Reader", state_code: "TX", zip: "78701" },
        items: [{ sync_variant_id: 70, quantity: 2 }],
      },
    });
    expect((sent.at(-1)!.body as { external_id: string }).external_id).toHaveLength(32);
  });

  it("never orders twice, and confirms a draft left behind", async () => {
    const done = fakeVendors({ "GET /orders/@": { result: { status: "pending" } } });
    await shop.fulfill("pf", session);
    expect(done.map((s) => s.method)).toEqual(["GET"]);
    const draft = fakeVendors({
      "GET /orders/@": { result: { status: "draft" } },
      "POST /orders/@": { result: {} },
    });
    await shop.fulfill("pf", session);
    expect(draft.at(-1)?.url).toMatch(/\/confirm$/);
  });

  it("leaves a test-mode checkout as a draft, so nothing is charged or shipped", async () => {
    const test = { ...session, livemode: false };
    const fresh = fakeVendors({ "POST /orders": { result: { status: "draft" } } });
    await shop.fulfill("pf", test);
    expect(fresh.at(-1)?.url).toBe("https://api.printful.com/orders?confirm=false");
    const again = fakeVendors({ "GET /orders/@": { result: { status: "draft" } } });
    await shop.fulfill("pf", test);
    expect(again.map((s) => s.method)).toEqual(["GET"]);
  });

  it("keeps an order Printful marked failed an error until it is fixed", async () => {
    fakeVendors({ "GET /orders/@": { result: { status: "failed" } } });
    await expect(shop.fulfill("pf", session)).rejects.toThrow(/failed/);
    fakeVendors({ "POST /orders": { result: { status: "failed" } } });
    await expect(shop.fulfill("pf", session)).rejects.toThrow(/failed/);
  });

  it("answers the checkout route 503 while closed and 409 for an unsellable variant", async () => {
    const buy = (secrets: Record<string, string>) =>
      postJson(
        "/shop/checkout",
        JSON.stringify({ productId: 7, variantId: 71, quantity: 1 }),
        secrets,
      );
    expect((await buy({ PRINTFUL_TOKEN: "" })).status).toBe(503);
    fakeVendors({ "GET /store/products/7": product });
    expect((await buy(open)).status).toBe(409);
  });

  it("answers Stripe's event with an error while Printful will not take the order, so Stripe sends it again", async () => {
    const body = JSON.stringify({
      id: "evt_1",
      type: "checkout.session.completed",
      data: { object: session },
    });
    const t = Math.floor(Date.now() / 1000);
    const signed = `t=${t},v1=${await hmacSha256Hex(open.STRIPE_WEBHOOK_SECRET, `${t}.${body}`)}`;
    const plus = { STRIPE_PRICE_MONTHLY: "price_m", STRIPE_PRICE_ANNUAL: "price_y" };
    const deliver = () =>
      postJson("/webhooks/stripe", body, { ...open, ...plus }, { "stripe-signature": signed });
    const refused = fakeVendors({});
    expect((await deliver()).status).toBeGreaterThanOrEqual(500);
    expect(refused.at(-1)).toMatchObject({ method: "POST" });
    const sent = fakeVendors({ "POST /orders": { result: {} } });
    expect((await deliver()).status).toBe(200);
    expect(sent.filter((s) => s.method === "POST")).toHaveLength(1);
  });

  it("refuses an event Stripe did not sign: a made-up signature, another secret, or an old timestamp", async () => {
    const body = JSON.stringify({
      id: "evt_forged",
      type: "checkout.session.completed",
      data: { object: session },
    });
    const sign = async (secret: string, t = Math.floor(Date.now() / 1000)) =>
      `t=${t},v1=${await hmacSha256Hex(secret, `${t}.${body}`)}`;
    const sent = fakeVendors({ "POST /orders": { result: {} } });
    const secrets = { ...open, STRIPE_PRICE_MONTHLY: "price_m", STRIPE_PRICE_ANNUAL: "price_y" };
    const deliver = (signature?: string) =>
      postJson(
        "/webhooks/stripe",
        body,
        secrets,
        signature ? { "stripe-signature": signature } : {},
      );

    for (const signature of [
      undefined,
      "forged",
      await sign("another-secret"),
      await sign(open.STRIPE_WEBHOOK_SECRET, Math.floor(Date.now() / 1000) - 3600),
    ]) {
      const res = await deliver(signature);
      expect(res.status, String(signature)).toBeGreaterThanOrEqual(400);
      expect(res.status, String(signature)).toBeLessThan(500);
    }
    // Nothing was ordered for any of them; the same body with Stripe's own signature is.
    expect(sent).toEqual([]);
    expect((await deliver(await sign(open.STRIPE_WEBHOOK_SECRET))).status).toBe(200);
    expect(sent.filter((s) => s.method === "POST")).toHaveLength(1);
  });

  it("sends nothing for an unpaid checkout, and leaves Foxing's own checkouts alone", async () => {
    const sent = fakeVendors({});
    await shop.fulfill("pf", { ...session, payment_status: "unpaid" });
    expect(sent).toEqual([]);
    expect(shop.isShopEvent({ type: "checkout.session.completed", object: session })).toBe(true);
    // A leader's connected account cannot order from the shop at Foxing's cost.
    const theirs = { type: "checkout.session.completed", object: session, account: "acct_1" };
    expect(shop.isShopEvent(theirs)).toBe(false);
    expect(
      shop.isShopEvent({
        type: "checkout.session.completed",
        object: { metadata: { order_id: "1" } },
      }),
    ).toBe(false);
  });
});
