import { earningsNote, earningsRows, refundAsk, saleLine } from "@foxing/client/earnings";
import { meetingMoneyDraft, meetingMoneyFrom, meetingMoneyLine } from "@foxing/client/money-forms";
import { meetingAnswers } from "@foxing/client/talk-words";
import type { ReadMeeting } from "@foxing/types";
import { beforeEach, expect, test, vi } from "vitest";

const phone = vi.hoisted(() => {
  process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY = "goog_test";
  return {
    userId: "u1",
    asked: undefined as { orderId: string; productId: string } | undefined,
    placed: { status: "pending", storeOwesRefund: false },
    kept: new Map<string, string>(),
    alert: vi.fn(),
    cancel: vi.fn(),
    effects: [] as (() => void)[],
    cache: new Map<string, unknown>(),
    order: vi.fn(),
    cells: [] as unknown[],
    at: 0,
    store: {
      configure: vi.fn(),
      logIn: vi.fn(async () => {}),
      purchaseStoreProduct: vi.fn(async () => {}),
      PURCHASES_ERROR_CODE: {
        PURCHASE_CANCELLED_ERROR: "1",
        PURCHASE_NOT_ALLOWED_ERROR: "3",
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
vi.mock("react-native-purchases", () => ({ default: phone.store }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: unknown }) => ({
    data: phone.cache.get(JSON.stringify(queryKey)) ?? {},
  }),
  useQueryClient: () => ({
    invalidateQueries: async () => {},
    setQueryData: (key: unknown, data: unknown) => phone.cache.set(JSON.stringify(key), data),
  }),
}));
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
// Each render reads the hook's cells again from the first.
vi.mock("react", async (real) => ({
  ...(await real<typeof import("react")>()),
  useEffect: (run: () => void) => void phone.effects.push(run),
  useState: (first: unknown) => {
    const i = phone.at++;
    if (!(i in phone.cells)) phone.cells[i] = first;
    return [phone.cells[i], (next: unknown) => void (phone.cells[i] = next)];
  },
}));

const { appCents, openStore, priceLine } = await import("../lib/store");
const { useStoreBuy: storeBuy } = await import("../lib/store-buy");
const usd = (cents: number, kind: "once" | "monthly" | "yearly" | "group" = "once") => ({
  cents,
  currency: "usd",
  kind,
});
const render = (path = "/reads/r1/checkout") => {
  phone.at = 0;
  phone.effects = [];
  return storeBuy(path, "pay_1149");
};
const product = { identifier: "pay_1149" } as never;

beforeEach(() => {
  phone.cells = [];
  phone.asked = { orderId: "o1", productId: "pay_1149" };
  phone.placed = { status: "pending", storeOwesRefund: false };
  phone.kept.clear();
  phone.cache.clear();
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

test("the store is opened once, and moves to the next reader who signs in", async () => {
  await openStore("u1");
  await openStore("u1");
  await openStore("u2");
  expect(phone.store.configure).toHaveBeenCalledTimes(1);
  expect(phone.store.configure).toHaveBeenCalledWith({ apiKey: "goog_test", appUserID: "u1" });
  expect(phone.store.logIn).toHaveBeenCalledTimes(1);
  expect(phone.store.logIn).toHaveBeenCalledWith("u2");
});

test("buying asks for the order, pays at the store, and waits for Foxing to hear of it", async () => {
  await render().buy(product, { code: "abc" });
  expect(phone.order).toHaveBeenCalledWith({
    path: "/reads/r1/checkout",
    store: "google",
    input: { code: "abc" },
  });
  expect(phone.store.purchaseStoreProduct).toHaveBeenCalledWith(product);
  expect(render()).toMatchObject({ waiting: "sent", paid: false, busy: false, problem: null });
  // Leaving the page and coming back does not offer to pay twice, and nothing else at that price is sold meanwhile.
  phone.cells = [];
  expect(render().waiting).toBe("sent");
  phone.cells = [];
  expect(render("/reads/r1/gift").waiting).toBe("other");
  // The order's own time ran out, but the store's report may still come.
  phone.placed = { status: "expired", storeOwesRefund: false };
  expect(render().waiting).toBe("sent");
});

/** Runs the screen's effects, as after a render, and draws it again. */
async function settle() {
  render();
  for (const run of phone.effects) run();
  await new Promise((done) => setTimeout(done));
  return render();
}

test("the store's report ends the wait: paid, or too late and the store's to give back", async () => {
  await render().buy(product);
  phone.placed = { status: "paid", storeOwesRefund: false };
  expect(await settle()).toMatchObject({ waiting: null, paid: true });
  phone.placed = { status: "pending", storeOwesRefund: false };
  await render().buy(product);
  phone.placed = { status: "expired", storeOwesRefund: true };
  expect(await settle()).toMatchObject({ waiting: null, paid: false });
  expect(phone.alert).toHaveBeenCalledTimes(1);
  expect(phone.alert.mock.calls[0]?.[1]).toContain("Ask Google Play for a refund.");
});

test("a payment whose own screen is gone is settled by the next at its price", async () => {
  await render().buy(product);
  phone.cells = [];
  phone.placed = { status: "paid", storeOwesRefund: false };
  const gift = "/reads/r1/gift";
  expect(render(gift).waiting).toBe("other");
  for (const run of phone.effects) run();
  await new Promise((done) => setTimeout(done));
  expect(render(gift)).toMatchObject({ waiting: null, paid: false });
});

test("nothing is paid when the order is refused or its price is not the one shown", async () => {
  phone.asked = undefined;
  await render().buy(product);
  phone.asked = { orderId: "o1", productId: "pay_1199" };
  await render().buy(product);
  expect(phone.store.purchaseStoreProduct).not.toHaveBeenCalled();
  expect(render()).toMatchObject({
    waiting: null,
    problem: "The price has just changed. Look at it again before you pay.",
  });
  expect(phone.cancel).toHaveBeenCalledWith("o1");
});

test("closing the store's sheet says nothing, a payment still to be approved waits, and a failure is said", async () => {
  const fails = (code: string) =>
    phone.store.purchaseStoreProduct.mockImplementationOnce(async () => {
      throw Object.assign(new Error("store"), { code });
    });
  fails("1");
  await render().buy(product);
  expect(render()).toMatchObject({ waiting: null, busy: false, problem: null });
  // The order is let go, so a card can pay for it.
  expect(phone.cancel).toHaveBeenCalledWith("o1");
  fails("2");
  await render().buy(product);
  // It may have taken the money, so it is not offered again until the buyer says it did not.
  expect(render()).toMatchObject({ waiting: "unsure", problem: null });
  await render().forget();
  expect(render().waiting).toBeNull();
  fails("20");
  await render().buy(product);
  expect(render()).toMatchObject({ waiting: "approval", problem: null });
  await render().forget();
  expect(render().waiting).toBeNull();
});

const meeting = (money: Partial<NonNullable<ReadMeeting["money"]>> | null) =>
  ({
    rsvpLimit: null,
    rsvps: { going: 0 },
    myRsvp: null,
    money: money && { costCents: null, myOrderId: null, ...money },
  }) as ReadMeeting;

test("where a ticket is sold, only the leader and those who bought one can say they are going", () => {
  const going = (m: ReadMeeting, owner?: boolean) =>
    meetingAnswers(m, owner).some((a) => a.status === "going");
  expect(going(meeting({}))).toBe(false);
  expect(going(meeting({}), true)).toBe(true);
  expect(going(meeting({ myOrderId: "o1" }))).toBe(true);
  expect(going(meeting({ costCents: 5000 }))).toBe(true);
  expect(going(meeting(null))).toBe(true);
});

test("a meeting's price form saves a ticket or a shared cost, and never an amount it cannot read", () => {
  const draft = { ...meetingMoneyDraft(null), amount: "$1,000" };
  expect(meetingMoneyFrom(draft)).toEqual({ priceCents: 100_000, costCents: null, costNote: null });
  expect(meetingMoneyFrom({ ...draft, amount: "" })).toMatchObject({ priceCents: null });
  expect(meetingMoneyFrom({ ...draft, amount: "ten" })).toMatch(/^Enter each amount/);
  expect(meetingMoneyFrom({ ...draft, shared: true })).toMatch(/^Enter each amount/);
  const shared = { shared: true, amount: "120", each: "10", note: " Room hire " };
  const saved = { priceCents: 1000, costCents: 12_000, costNote: "Room hire" };
  expect(meetingMoneyFrom(shared)).toEqual(saved);
  const money = { ...saved, dueCents: 1000, paidCents: 2000, paidBy: ["a", "b"], myOrderId: null };
  expect(meetingMoneyLine(money)).toBe("Room hire $120.00 · $10.00 each · $20.00 paid by 2");
  expect(meetingMoneyDraft(money)).toEqual({ ...shared, note: "Room hire" });
});

test("earnings add up in the same words on the website and the phone", () => {
  const total = {
    currency: "usd",
    paidSeats: 2,
    grossCents: 2000,
    cardFeeCents: 118,
    foxingFeeCents: 188,
    unsettledCents: 0,
    takenBackCents: 0,
    refundedCents: 500,
    recoveredCents: 0,
    netCents: 1694,
  } as never;
  expect(earningsRows(total).map((r) => `${r.label} ${r.amount}`)).toEqual([
    "Seats paid for 2",
    "Readers paid $20.00",
    "Card fees −$1.18",
    "Foxing's fee −$1.88",
    "Yours $16.94",
  ]);
  expect(earningsNote(total)).toBe(
    "Readers were given back $5.00. A payment settles a few minutes after it is made.",
  );
  const sale = {
    kind: "gift",
    status: "paid",
    seatCount: 1,
    refundedCents: 0,
    price: usd(1000),
    buyer: null,
  } as never;
  expect(saleLine(sale, "usd")).toBe("Gift · $10.00 · paid");
  expect(refundAsk(sale).body[1]).toBe("The place it paid for ends.");
});
