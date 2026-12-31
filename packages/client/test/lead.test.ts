import { describe, expect, it } from "vitest";
import type { ReadInfo } from "@foxing/types";
import { endingWords, removeWords, splitByPages } from "../src/lead";

describe("a print book split by pages", () => {
  it("names each part for its pages, leaves none out and none twice", () => {
    expect(splitByPages(300, 5)).toEqual([
      "Pages 1 to 60",
      "Pages 61 to 120",
      "Pages 121 to 180",
      "Pages 181 to 240",
      "Pages 241 to 300",
    ]);
    expect(splitByPages(10, 3)).toEqual(["Pages 1 to 3", "Pages 4 to 6", "Pages 7 to 10"]);
    expect(splitByPages(2, 2)).toEqual(["Page 1", "Page 2"]);
    expect(splitByPages(3, 5)).toEqual([]);
    expect(splitByPages(Number.NaN, 2)).toEqual([]);
    expect(splitByPages(100, 0)).toEqual([]);
  });
});

describe("what a leader is told before a read ends", () => {
  const read = {
    selfPaced: true,
    price: { cents: 1000, currency: "usd", kind: "once" },
  } as ReadInfo;
  const said = (kind: "finish" | "cancel", due: Parameters<typeof endingWords>[2], of = read) =>
    endingWords(kind, of, due).body.join(" ");

  it("says what goes back, and never more than that", () => {
    expect(said("cancel", { cents: 2250, inApp: false })).toContain(
      "every seat ends now. Its readers get back $22.50 in all.",
    );
    expect(said("finish", { cents: 1250, inApp: false })).toContain("paid for in the last 30 days");
    const dated = { ...read, selfPaced: false } as ReadInfo;
    expect(said("finish", { cents: 700, inApp: false }, dated)).toMatch(
      /back \$7\.00 in all\. That is for chapters that have not opened\. A seat refunded in full ends\.$/,
    );
    expect(said("finish", { cents: 0, inApp: false })).toMatch(/talk\. No refund is owed\.$/);
    expect(said("cancel", { cents: 0, inApp: true })).toContain("refunded by its store");
    // A read nobody paid for says nothing of money.
    const free = { ...read, price: null } as ReadInfo;
    expect(said("cancel", { cents: null, inApp: false }, free)).toBe(
      "The readers are told. They keep what had opened, to read and not to write in. This cannot be undone.",
    );
    expect(removeWords(false, { cents: 700, inApp: false })[1]).toBe("They get back $7.00.");
    // The amount did not load.
    expect(removeWords(false, null)[1]).toContain("could not be counted");
    expect(removeWords(false, null)[1]).toContain("what Foxing's terms say");
  });
});
