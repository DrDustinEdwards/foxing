import { describe, expect, it } from "vitest";
import { refundableCents } from "../src/domain/refund-rule";

describe("a refund of a month past due", () => {
  it("is nothing, since the last payment bought the month before", () => {
    const now = Date.UTC(2027, 0, 20);
    const late = {
      order: { kind: "seat", priceKind: "monthly", status: "past_due" },
      payment: { amountCents: 1000, refundedCents: 0, paidAt: new Date(now - 33 * 86_400_000) },
      selfPaced: false,
      clock: { chapters: 0, opened: 0, lastOpenedAt: null },
      finished: 0,
      now,
      dues: true,
    };
    expect(refundableCents({ ...late, by: "removed" })).toBe(0);
    expect(refundableCents({ ...late, by: "canceled" })).toBe(0);
    expect(refundableCents({ ...late, by: "leader" })).toBe(1000);
  });
});
