import { describe, expect, it } from "vitest";
import { refundTerms } from "../src/billing/config";
import { refundableCents } from "../src/domain/refund-rule";
import { CANCELED } from "../src/repositories/orders";

const DAY = 24 * 60 * 60_000;

describe("refundableCents", () => {
  const now = Date.UTC(2027, 0, 20);
  const base = {
    by: "buyer" as const,
    order: { kind: "seat", priceKind: "once", status: "paid" },
    payment: { amountCents: 1000, refundedCents: 0, paidAt: new Date(now - 3 * DAY) },
    selfPaced: false,
    clock: { chapters: 10, opened: 1, lastOpenedAt: now - DAY },
    finished: 0,
    now,
  };
  const at = (opened: number) => ({ ...base.clock, opened });

  it("is everything until the second chapter opens, then nothing for the buyer", () => {
    expect(refundableCents(base)).toBe(1000);
    expect(refundableCents({ ...base, clock: at(0) })).toBe(1000);
    expect(refundableCents({ ...base, clock: at(2) })).toBe(0);
  });

  it("is the unopened share, rounded up, when the leader removes a reader or cancels", () => {
    for (const by of ["removed", "canceled"] as const) {
      // Never less than the buyer could have asked for themselves.
      expect(refundableCents({ ...base, by, clock: at(1) })).toBe(1000);
      expect(refundableCents({ ...base, by, clock: at(3) })).toBe(700);
      expect(
        refundableCents({ ...base, by, clock: { chapters: 3, opened: 2, lastOpenedAt: 0 } }),
      ).toBe(334);
      expect(refundableCents({ ...base, by, clock: at(10) })).toBe(0);
      // A read with no chapters yet has opened nothing.
      expect(
        refundableCents({ ...base, by, clock: { chapters: 0, opened: 0, lastOpenedAt: null } }),
      ).toBe(1000);
    }
    // What was already given back comes off.
    const payment = { ...base.payment, refundedCents: 500 };
    expect(refundableCents({ ...base, by: "removed", clock: at(3), payment })).toBe(200);
  });

  it("is whatever is left when the leader gives it", () => {
    const payment = { ...base.payment, refundedCents: 250 };
    expect(refundableCents({ ...base, by: "leader", clock: at(9), payment })).toBe(750);
  });

  it("is seven days and one finished chapter for a self-paced read", () => {
    const selfPaced = { ...base, selfPaced: true, clock: at(10) };
    expect(refundableCents({ ...selfPaced, finished: 1 })).toBe(1000);
    expect(refundableCents({ ...selfPaced, finished: 2 })).toBe(0);
    const old = { ...base.payment, paidAt: new Date(now - 8 * DAY) };
    expect(refundableCents({ ...selfPaced, payment: old })).toBe(0);
  });

  it("is seven days and one finished chapter for each month of a self-paced read", () => {
    const monthly = {
      ...base,
      selfPaced: true,
      order: { ...base.order, priceKind: "monthly" },
      clock: { chapters: 10, opened: 10, lastOpenedAt: null },
    };
    expect(refundableCents(monthly)).toBe(1000);
    expect(refundableCents({ ...monthly, finished: 2 })).toBe(0);
    expect(refundableCents({ ...monthly, finished: 2, by: "canceled" })).toBe(1000);
    const old = { ...base.payment, paidAt: new Date(now - 8 * DAY) };
    expect(refundableCents({ ...monthly, payment: old })).toBe(0);
  });

  it("is the unfinished share when the leader ends a self-paced read or removes a reader, however long ago they paid", () => {
    const old = { ...base.payment, paidAt: new Date(now - 200 * DAY) };
    const selfPaced = { ...base, selfPaced: true, clock: at(10), payment: old };
    for (const by of ["removed", "canceled"] as const) {
      const back = (finished: number, chapters = 10) =>
        refundableCents({
          ...selfPaced,
          by,
          finished,
          clock: { chapters, opened: chapters, lastOpenedAt: 0 },
        });
      expect([0, 1, 3, 10].map((n) => back(n))).toEqual([1000, 1000, 700, 0]);
      // Rounded up for the reader.
      expect(back(2, 3)).toBe(334);
    }
    // What was already given back comes off.
    const partly = { ...old, refundedCents: 500 };
    expect(refundableCents({ ...selfPaced, by: "removed", finished: 3, payment: partly })).toBe(
      200,
    );
  });

  it("is a self-paced month in its first seven days, then its unused days, when the leader ends it", () => {
    const month = (paidDaysAgo: number) => ({
      ...base,
      by: "canceled" as const,
      selfPaced: true,
      finished: 9,
      order: {
        ...base.order,
        priceKind: "monthly",
        periodEnd: new Date(now + (30 - paidDaysAgo) * DAY),
      },
      payment: { amountCents: 3000, refundedCents: 0, paidAt: new Date(now - paidDaysAgo * DAY) },
    });
    expect(refundableCents(month(7))).toBe(3000);
    expect(refundableCents(month(10))).toBe(2000);
    expect(refundableCents(month(30))).toBe(0);
  });

  it("is the same when the leader finishes a self-paced read, for seats paid for in the 30 days before", () => {
    const done = { ...base, by: "finished" as const, selfPaced: true, finished: 3, clock: at(10) };
    const paidAgo = (days: number) => ({ ...base.payment, paidAt: new Date(now - days * DAY) });
    expect(refundableCents({ ...done, payment: paidAgo(30) })).toBe(700);
    expect(refundableCents({ ...done, payment: paidAgo(31) })).toBe(0);
    // Asked again later, the 30 days still count from the finish.
    expect(refundableCents({ ...done, payment: paidAgo(33), endedAt: now - 5 * DAY })).toBe(700);
    // A month charged since the finish, because Stripe could not stop it then, goes back by its unused days.
    const order = { ...base.order, priceKind: "monthly", periodEnd: new Date(now + 21 * DAY) };
    expect(refundableCents({ ...done, order, payment: paidAgo(9), endedAt: now - 10 * DAY })).toBe(
      700,
    );
    // Nothing else is owed by a finish: a dated read whose chapters have all opened, a ticket, a gift nobody claimed.
    expect(refundableCents({ ...done, selfPaced: false })).toBe(0);
    for (const kind of ["ticket", "gift", "give"])
      expect(
        refundableCents({ ...done, order: { ...base.order, kind }, meetingAt: now + DAY }),
      ).toBe(0);
  });

  it("is what a cancel owes when the leader finishes a dated read before its last chapter opens", () => {
    const early = { ...base, by: "finished" as const };
    expect(refundableCents({ ...early, clock: at(1) })).toBe(1000);
    expect(refundableCents({ ...early, clock: at(3) })).toBe(700);
    const monthly = { ...early, order: { ...base.order, priceKind: "monthly" } };
    expect(refundableCents({ ...monthly, clock: at(3) })).toBe(0);
    expect(refundableCents({ ...monthly, clock: { ...at(3), lastOpenedAt: now - 5 * DAY } })).toBe(
      1000,
    );
    // A read of one chapter is over once that opens.
    expect(refundableCents({ ...early, clock: { ...at(1), chapters: 1 } })).toBe(0);
    expect(refundTerms({ kind: "seat", priceKind: "once" })).toContain("finishes it early");
  });

  it("is the month just paid for a monthly seat, if no chapter has opened in it", () => {
    const monthly = { ...base, order: { ...base.order, priceKind: "monthly" }, clock: at(6) };
    expect(refundableCents(monthly)).toBe(0);
    expect(refundableCents({ ...monthly, clock: { ...at(6), lastOpenedAt: now - 5 * DAY } })).toBe(
      1000,
    );
  });

  it("is nothing after seven days for dues paid once, and the terms say so", () => {
    const dues = { ...base, dues: true, clock: { chapters: 0, opened: 0, lastOpenedAt: null } };
    const paidAgo = (days: number) => ({ ...base.payment, paidAt: new Date(now - days * DAY) });
    for (const by of ["buyer", "removed", "canceled"] as const) {
      expect(refundableCents({ ...dues, by, payment: paidAgo(7) })).toBe(1000);
      expect(refundableCents({ ...dues, by, payment: paidAgo(8) })).toBe(0);
    }
    const terms = (priceKind: string) => refundTerms({ kind: "seat", priceKind, of: "club" });
    expect(terms("once")).toContain("After that it is not refunded");
    expect(terms("once")).not.toContain("unused days");
    for (const kind of ["monthly", "yearly"]) expect(terms(kind)).toContain("the unused days");
  });

  it("is nothing for a month past due, since the last payment bought the month before", () => {
    const late = { ...base, order: { kind: "seat", priceKind: "monthly", status: "past_due" } };
    const payment = { ...base.payment, paidAt: new Date(now - 33 * DAY) };
    const unpaid = { ...late, payment, dues: true, clock: { ...at(0), lastOpenedAt: null } };
    expect(refundableCents({ ...unpaid, by: "removed" })).toBe(0);
    expect(refundableCents({ ...unpaid, by: "canceled" })).toBe(0);
    expect(refundableCents({ ...unpaid, by: "leader" })).toBe(1000);
  });

  it("is nothing for Plus, an unpaid order or one already ended", () => {
    expect(refundableCents({ ...base, order: { ...base.order, kind: "plus" } })).toBe(0);
    expect(refundableCents({ ...base, payment: null })).toBe(0);
    for (const status of ["pending", "refunded", CANCELED, "expired", "disputed"])
      expect(refundableCents({ ...base, by: "leader", order: { ...base.order, status } })).toBe(0);
  });
});

describe("refundableCents for a club's money", () => {
  const now = Date.UTC(2027, 0, 20);
  const dues = {
    by: "buyer" as const,
    order: {
      kind: "seat",
      priceKind: "yearly",
      status: "paid",
      periodEnd: new Date(now + 265 * DAY),
    },
    payment: { amountCents: 3650, refundedCents: 0, paidAt: new Date(now - 100 * DAY) },
    selfPaced: false,
    clock: { chapters: 0, opened: 0, lastOpenedAt: null },
    finished: 0,
    now,
    dues: true,
  };
  const fresh = { ...dues, payment: { ...dues.payment, paidAt: new Date(now - 6 * DAY) } };

  it("gives dues back in full for seven days, then only the unused time when the leader ends it", () => {
    expect(refundableCents(fresh)).toBe(3650);
    expect(refundableCents(dues)).toBe(0);
    for (const by of ["removed", "canceled"] as const)
      expect(refundableCents({ ...dues, by })).toBe(2650);
    expect(refundableCents({ ...dues, by: "leader" })).toBe(3650);
    // Counted in whole days: asked again an hour later, the same amount, so Stripe sees the same refund and not a second one.
    const later = { ...dues, by: "removed" as const, now: now + 60 * 60_000 };
    expect(refundableCents(later)).toBe(refundableCents({ ...later, now: now + 2 * 60 * 60_000 }));
    // Dues paid once have no time left to count.
    const once = { ...dues, order: { ...dues.order, priceKind: "once", periodEnd: null } };
    expect(refundableCents({ ...once, by: "removed" })).toBe(0);
  });

  it("gives a ticket or a share back until the meeting begins, and a donation only from the leader", () => {
    const ticket = {
      ...dues,
      dues: false,
      order: { kind: "ticket", priceKind: "once", status: "paid" },
    };
    expect(refundableCents({ ...ticket, meetingAt: now + DAY })).toBe(3650);
    expect(refundableCents({ ...ticket, by: "canceled", meetingAt: now + DAY })).toBe(3650);
    expect(refundableCents({ ...ticket, meetingAt: now - DAY })).toBe(0);
    // A meeting called off never begins: its tickets go back whenever they are found. One that is gone gives nothing.
    expect(refundableCents({ ...ticket, meetingAt: Infinity })).toBe(3650);
    expect(refundableCents({ ...ticket, meetingAt: null })).toBe(0);
    const give = { ...dues, order: { kind: "give", priceKind: "once", status: "paid" } };
    expect(refundableCents({ ...give, by: "canceled" })).toBe(0);
    expect(refundableCents({ ...give, by: "leader" })).toBe(3650);
  });

  it("gives a gift back in full until someone claims it, and then counts its year from the claim", () => {
    const gift = { ...dues, order: { ...dues.order, kind: "gift", forUserId: null } };
    expect(refundableCents(gift)).toBe(3650);
    // Paid 100 days ago and claimed today: the year it pays for ends 365 days from now.
    const claimed = { ...gift.order, forUserId: "bob", periodEnd: new Date(now + 365 * DAY) };
    // Its buyer cannot take a claimed seat back.
    expect(refundableCents({ ...gift, order: claimed })).toBe(0);
    expect(refundableCents({ ...gift, by: "removed", order: claimed })).toBe(3650);
    const used = { ...claimed, periodEnd: new Date(now + 265 * DAY) };
    expect(refundableCents({ ...gift, by: "removed", order: used })).toBe(2650);
  });
});
