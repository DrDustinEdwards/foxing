import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { renderHook } from "../../../packages/client/test/render-hook";

const phone = vi.hoisted(() => {
  process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY = "goog_test";
  return {
    userId: "u1",
    asked: undefined as { orderId: string; productId: string } | undefined,
    placed: { status: "pending", storeOwesRefund: false },
    kept: new Map<string, string>(),
    alert: vi.fn(),
    cancel: vi.fn(),
    order: vi.fn(),
    store: {
      configure: vi.fn(),
      logIn: vi.fn(async () => {}),
      logOut: vi.fn(async () => {}),
      setAttributes: vi.fn(async () => {}),
      purchaseStoreProduct: vi.fn(async () => {}),
      PURCHASES_ERROR_CODE: {
        PURCHASE_CANCELLED_ERROR: "1",
        PURCHASE_NOT_ALLOWED_ERROR: "3",
        PRODUCT_NOT_AVAILABLE_FOR_PURCHASE_ERROR: "5",
        PAYMENT_PENDING_ERROR: "20",
      },
    },
  };
});
vi.mock("react-native", () => ({ Platform: { OS: "android" }, Alert: { alert: phone.alert } }));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => phone.kept.get(key) ?? null,
    setItem: async (key: string, value: string) => void phone.kept.set(key, value),
  },
}));
vi.mock("@sentry/react-native", () => ({ captureException: () => {} }));
vi.mock("@/lib/api", () => ({ readerKey: (name: string) => `reader.${phone.userId}.${name}` }));
vi.mock("react-native-purchases", () => ({ default: phone.store }));
vi.mock("@foxing/client", () => ({
  keys: { reads: ["reads"], orders: ["orders"] },
  useMe: () => ({ data: { user: { id: phone.userId } } }),
  useOrder: (id: string | null) => ({ data: id ? phone.placed : undefined }),
  useCancelOrder: () => ({ run: phone.cancel }),
}));
vi.mock("@foxing/client/store-order", () => ({
  useStoreOrder: () => ({
    pending: false,
    error: null,
    run: async (ask: unknown) => {
      phone.order(ask);
      return phone.asked;
    },
  }),
}));
const { appCents, closeStore, openStore, priceLine } = await import("../lib/store");
const { useStoreBuy } = await import("../lib/store-buy");
const usd = (cents: number, kind: "once" | "monthly" | "yearly" | "group" = "once") => ({
  cents,
  currency: "usd",
  kind,
});
let queries = new QueryClient();
// Long enough for the query library, which answers over a few turns of the clock.
const settle = () => act(() => new Promise((done) => setTimeout(done, 25)));
/** A screen that sells what is at `path`, once the phone has been read. */
async function screen(path = "/reads/r1/checkout") {
  const hook = renderHook(
    () => useStoreBuy(path, "pay_1149"),
    (children) => createElement(QueryClientProvider, { client: queries }, children),
  );
  await settle();
  return Object.assign(hook, {
    async buy(input?: Record<string, unknown>) {
      await act(() => hook.now.buy(product, input));
      await settle();
    },
    async forget() {
      await act(async () => {
        await hook.now.forget();
      });
      await settle();
    },
    /** Foxing answers for the order again. */
    async hears(placed: typeof phone.placed) {
      phone.placed = placed;
      hook.rerender();
      await settle();
    },
  });
}
const product = { identifier: "pay_1149" } as never;

beforeEach(() => {
  phone.asked = { orderId: "o1", productId: "pay_1149" };
  phone.placed = pending;
  phone.kept.clear();
  queries = new QueryClient();
  phone.alert.mockClear();
  phone.cancel.mockClear();
  phone.order.mockClear();
  phone.store.purchaseStoreProduct.mockReset().mockImplementation(async () => {});
});

test("a seat costs the store's step here, for a time that ends by itself", () => {
  expect(priceLine(usd(1000), false)).toBe("$11.49");
  expect(priceLine(usd(1000), false, "CA")).toBe("about US$11.49");
  expect(priceLine(usd(1000, "monthly"), false)).toBe("$11.49 for a month");
  expect(priceLine(null, false)).toBe("Free");
  expect(priceLine(usd(1000, "group"), false)).toBe("Free");
  // Above the last step the store sells nothing: the website's price only where its page may be linked to.
  expect(appCents(usd(900_000))).toBeNull();
  expect(priceLine(usd(900_000), false)).toBeNull();
  expect(priceLine(usd(900_000), true)).toBe("$9,000.00");
});

test("the store is opened once, moves to the next reader who signs in, and is closed at sign-out", async () => {
  await openStore("u1");
  await openStore("u1");
  await openStore("u2");
  expect(phone.store.configure).toHaveBeenCalledTimes(1);
  expect(phone.store.configure).toHaveBeenCalledWith({ apiKey: "goog_test", appUserID: "u1" });
  expect(phone.store.logIn).toHaveBeenCalledTimes(1);
  expect(phone.store.logIn).toHaveBeenCalledWith("u2");
  // A sign-out lets go of the reader, so the same one signing in again is named again.
  await closeStore();
  expect(phone.store.logOut).toHaveBeenCalledTimes(1);
  await openStore("u2");
  expect(phone.store.configure).toHaveBeenCalledTimes(1);
  expect(phone.store.logIn).toHaveBeenCalledTimes(2);
});

const pending = { status: "pending", storeOwesRefund: false };
const gift = "/reads/r1/gift";

test("buying asks for the order, pays at the store, and waits for Foxing to hear of it", async () => {
  let page = await screen();
  await page.buy({ code: "abc" });
  expect(phone.order).toHaveBeenCalledWith({
    path: "/reads/r1/checkout",
    store: "google",
    input: { code: "abc" },
  });
  expect(phone.store.setAttributes).toHaveBeenCalledWith({ order_id: "o1" });
  expect(phone.store.purchaseStoreProduct).toHaveBeenCalledWith(product);
  expect(page.now).toMatchObject({ waiting: "sent", paid: false, busy: false, problem: null });
  // Leaving the page and coming back does not offer to pay twice, and nothing else at that price is sold meanwhile.
  page.unmount();
  queries = new QueryClient();
  expect((await screen(gift)).now.waiting).toBe("other");
  page = await screen();
  expect(page.now.waiting).toBe("sent");
  // The order's own time ran out, but the store's report may still come.
  await page.hears({ status: "expired", storeOwesRefund: false });
  expect(page.now.waiting).toBe("sent");
});

test("the store's report ends the wait: paid, or too late and the store's to give back", async () => {
  const page = await screen();
  await page.buy();
  await page.hears({ status: "paid", storeOwesRefund: false });
  expect(page.now).toMatchObject({ waiting: null, paid: true });
  await page.hears(pending);
  await page.buy();
  await page.hears({ status: "expired", storeOwesRefund: true });
  expect(page.now).toMatchObject({ waiting: null, paid: false });
  expect(phone.alert).toHaveBeenCalledTimes(1);
  expect(phone.alert.mock.calls[0]?.[1]).toContain("Ask Google Play for a refund.");
});

test("a payment whose own screen is gone is settled by the next at its price", async () => {
  const page = await screen();
  await page.buy();
  page.unmount();
  const next = await screen(gift);
  expect(next.now.waiting).toBe("other");
  await next.hears({ status: "paid", storeOwesRefund: false });
  expect(next.now).toMatchObject({ waiting: null, paid: false });
});

test("nothing is paid when the order is refused or its price is not the one shown", async () => {
  const page = await screen();
  phone.asked = undefined;
  await page.buy();
  phone.asked = { orderId: "o1", productId: "pay_1199" };
  await page.buy();
  expect(phone.store.purchaseStoreProduct).not.toHaveBeenCalled();
  expect(page.now).toMatchObject({
    waiting: null,
    problem: "The price has just changed. Look at it again before you pay.",
  });
  expect(phone.cancel).toHaveBeenCalledWith("o1");
});

test("closing the store's sheet says nothing, a payment still to be approved waits, and a failure is said", async () => {
  const page = await screen();
  const failing = (code: string) => {
    phone.store.purchaseStoreProduct.mockImplementationOnce(async () => {
      throw Object.assign(new Error("store"), { code });
    });
    return page.buy();
  };
  await failing("1");
  expect(page.now).toMatchObject({ waiting: null, busy: false, problem: null });
  // The order is let go, so a card can pay for it.
  expect(phone.cancel).toHaveBeenCalledWith("o1");
  // The store never opened its sheet: nothing was paid, and the buyer is told.
  await failing("5");
  expect(page.now).toMatchObject({
    waiting: null,
    problem: expect.stringContaining("not charged"),
  });
  await failing("2");
  // It may have taken the money, so it is not offered again until the buyer says it did not.
  expect(page.now).toMatchObject({ waiting: "unsure", problem: null });
  await page.forget();
  expect(page.now.waiting).toBeNull();
  await failing("20");
  expect(page.now).toMatchObject({ waiting: "approval", problem: null });
  await page.forget();
  expect(page.now.waiting).toBeNull();
});
