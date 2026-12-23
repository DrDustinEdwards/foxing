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
    status: undefined as string | undefined,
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
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("react-native-purchases", () => ({ default: phone.store }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: vi.fn(),
  useQueryClient: () => ({ invalidateQueries: async () => {} }),
}));
vi.mock("@foxing/client", () => ({
  keys: { reads: ["reads"], orders: ["orders"] },
  useMe: () => ({ data: { user: { id: phone.userId } } }),
  useOrder: (id: string | null) => ({ data: id ? { status: phone.status } : undefined }),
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
  useEffect: () => {},
  useState: (first: unknown) => {
    const i = phone.at++;
    if (!(i in phone.cells)) phone.cells[i] = first;
    return [phone.cells[i], (next: unknown) => void (phone.cells[i] = next)];
  },
}));

const { appCents, openStore, priceLine } = await import("../lib/store");
const { useStoreBuy } = await import("../lib/store-buy");
const usd = (cents: number, kind: "once" | "monthly" | "yearly" | "group" = "once") => ({
  cents,
  currency: "usd",
  kind,
});
const render = () => {
  phone.at = 0;
  return useStoreBuy("/reads/r1/checkout");
};
const product = { identifier: "pay_1149" } as never;

beforeEach(() => {
  phone.cells = [];
  phone.asked = { orderId: "o1", productId: "pay_1149" };
  phone.status = undefined;
  phone.order.mockClear();
  phone.store.purchaseStoreProduct.mockReset().mockImplementation(async () => {});
});

test("a seat costs the store's step here, for a time that ends by itself", () => {
  expect(priceLine(usd(1000), false)).toBe("$11.49");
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
  expect(render()).toMatchObject({ waiting: true, paid: false, busy: false, problem: null });
  phone.status = "paid";
  expect(render()).toMatchObject({ waiting: false, paid: true });
  phone.status = "expired";
  expect(render().problem).toBe(
    "Your payment came too late to get this. Ask Google Play for a refund.",
  );
});

test("nothing is paid when the order is refused or its price is not the one shown", async () => {
  phone.asked = undefined;
  await render().buy(product);
  phone.asked = { orderId: "o1", productId: "pay_1199" };
  await render().buy(product);
  expect(phone.store.purchaseStoreProduct).not.toHaveBeenCalled();
  expect(render()).toMatchObject({
    waiting: false,
    problem: "The price has just changed. Look at it again before you pay.",
  });
});

test("closing the store's sheet says nothing, a payment still to be approved waits, and a failure is said", async () => {
  const fails = (code: string) =>
    phone.store.purchaseStoreProduct.mockImplementationOnce(async () => {
      throw Object.assign(new Error("store"), { code });
    });
  fails("1");
  await render().buy(product);
  expect(render()).toMatchObject({ waiting: false, busy: false, problem: null });
  fails("2");
  await render().buy(product);
  expect(render().problem).toMatch(/^The payment did not finish/);
  fails("20");
  await render().buy(product);
  expect(render()).toMatchObject({ waiting: true, problem: null });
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
