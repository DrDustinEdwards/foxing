import type { ReadInfo } from "@foxing/types";
import { describe, expect, it } from "vitest";
import {
  NEW_READ,
  changedFields,
  fieldsOfRead,
  fieldsProblem,
  isDay,
  isTime,
  momentFrom,
  momentText,
  newReadFrom,
} from "../src/read-form";

const read = {
  id: "r1",
  title: "Middlemarch, slowly",
  about: "For patient readers.",
  book: { id: "b1", title: "Middlemarch", author: "George Eliot" },
  startsOn: "2027-01-15",
  openTime: "06:00",
  selfPaced: false,
  pace: { chaptersPerOpening: 2, weekdays: [1, 3, 5] },
  visibility: "public",
  memberApproval: false,
  joinQuestions: [],
  rules: null,
  welcome: null,
  seatLimit: 20,
  price: { cents: 500, currency: "usd", kind: "once" },
} as unknown as ReadInfo;

describe("isDay and isTime", () => {
  it("take a real day and a 24-hour time", () => {
    expect(isDay("2027-01-15")).toBe(true);
    expect(isTime("06:00")).toBe(true);
    expect(isTime("23:59")).toBe(true);
  });

  it("refuse a day the calendar does not have and a time the clock does not", () => {
    expect(isDay("2027-02-30")).toBe(false);
    expect(isDay("15/01/2027")).toBe(false);
    expect(isTime("24:00")).toBe(false);
    expect(isTime("6:00")).toBe(false);
  });
});

describe("momentFrom", () => {
  it("reads back what momentText wrote", () => {
    const at = new Date(2027, 0, 15, 6, 30).getTime();
    expect(momentText(at)).toBe("2027-01-15 06:30");
    expect(momentFrom(momentText(at))).toBe(at);
    expect(momentFrom("2027-01-15T06:30")).toBe(at);
  });

  it("is null when empty and NaN when it is not a date and time", () => {
    expect(momentFrom("  ")).toBeNull();
    expect(momentText(null)).toBe("");
    expect(momentFrom("2027-01-15")).toBeNaN();
    expect(momentFrom("tomorrow 06:00")).toBeNaN();
    expect(momentFrom("2027-01-15 06:00 pm")).toBeNaN();
  });
});

describe("fieldsProblem", () => {
  const ok = { ...NEW_READ, title: "A read" };

  it("lets a titled form through", () => {
    expect(fieldsProblem(ok)).toBeNull();
  });

  it("names the field that is wrong", () => {
    expect(fieldsProblem(NEW_READ)).toMatch(/title/);
    expect(fieldsProblem({ ...ok, startsOn: "Jan 15" })).toMatch(/first day/);
    expect(fieldsProblem({ ...ok, openTime: "6am" })).toMatch(/time/);
    expect(fieldsProblem({ ...ok, weekdays: [] })).toBe(
      "Tick a day or more for chapters to open on.",
    );
    expect(fieldsProblem({ ...ok, chaptersPerOpening: "0" })).toMatch(/1 to 50/);
    expect(fieldsProblem({ ...ok, seatLimit: "many" })).toMatch(/seat limit/);
    expect(fieldsProblem({ ...ok, seatLimit: "2001" })).toMatch(/seat limit/);
    expect(fieldsProblem({ ...ok, title: " " })).toMatch(/title/);
    expect(fieldsProblem({ ...ok, startsOn: "2027-02-30" })).toMatch(/first day/);
    expect(fieldsProblem({ ...ok, openTime: "24:00" })).toMatch(/time/);
  });

  it("does not ask a self-paced read for days", () => {
    expect(fieldsProblem({ ...ok, selfPaced: true, weekdays: [] })).toBeNull();
  });
});

describe("newReadFrom", () => {
  it("leaves out empty fields and sends the zone", () => {
    expect(newReadFrom({ ...NEW_READ, title: " A read " }, "America/Chicago")).toEqual({
      title: "A read",
      openTime: "06:00",
      selfPaced: false,
      pace: { chaptersPerOpening: 1, weekdays: [1, 2, 3, 4, 5, 6, 7] },
      visibility: "public",
      memberApproval: false,
      adultsOnly: false,
      timezone: "America/Chicago",
    });
  });
});

describe("changedFields", () => {
  it("is empty when nothing changed, whatever the read's price", () => {
    expect(changedFields(fieldsOfRead(read), fieldsOfRead(read))).toEqual({});
  });

  it("sends only what changed, and null for a cleared field", () => {
    const typed = { ...fieldsOfRead(read), about: "", seatLimit: "", weekdays: [5, 1] };
    expect(changedFields(typed, fieldsOfRead(read))).toEqual({
      about: null,
      seatLimit: null,
      pace: { chaptersPerOpening: 2, weekdays: [1, 5] },
    });
  });

  it("sends each other kind of change on its own", () => {
    const sent = (change: Partial<typeof NEW_READ>) =>
      changedFields({ ...fieldsOfRead(read), ...change }, fieldsOfRead(read));
    expect(sent({ title: "Emma" })).toEqual({ title: "Emma" });
    expect(sent({ selfPaced: true })).toEqual({ selfPaced: true });
    expect(sent({ adultsOnly: true })).toEqual({ adultsOnly: true });
    expect(sent({ joinQuestions: " Why this book? \n\n", welcome: "Hello." })).toEqual({
      joinQuestions: ["Why this book?"],
      welcome: "Hello.",
    });
  });
});

describe("the price", () => {
  it("is left out of a free new read and sent in cents for a paid one", () => {
    expect(newReadFrom({ ...NEW_READ, title: "T" }, "UTC").price).toBeUndefined();
    const paid = { ...NEW_READ, title: "T", priceKind: "monthly" as const, priceDollars: "5.5" };
    expect(fieldsProblem(paid)).toBeNull();
    expect(newReadFrom(paid, "UTC").price).toEqual({
      cents: 550,
      currency: "usd",
      kind: "monthly",
    });
  });

  it("is refused when it is not dollars and cents, or is under a dollar", () => {
    const priced = (priceDollars: string) =>
      fieldsProblem({ ...NEW_READ, title: "T", priceKind: "once", priceDollars });
    expect(priced("")).toMatch(/price/);
    expect(priced("5.555")).toMatch(/price/);
    expect(priced("0.50")).toMatch(/price/);
    expect(priced("abc")).toMatch(/price/);
    // From one dollar to ten thousand, as the web's own field allows.
    expect(priced("0.99")).toMatch(/price/);
    expect(priced("1")).toBeNull();
    expect(priced("10000")).toBeNull();
    expect(priced("10000.01")).toMatch(/price/);
  });

  it("is sent only when its leader changed it, and null when the read is made free", () => {
    const fields = fieldsOfRead(read);
    expect(fields.priceKind).toBe("once");
    expect(fields.priceDollars).toBe("5");
    expect(changedFields(fields, fieldsOfRead(read))).toEqual({});
    expect(changedFields({ ...fields, priceDollars: "7" }, fieldsOfRead(read))).toEqual({
      price: { cents: 700, currency: "usd", kind: "once" },
    });
    expect(changedFields({ ...fields, priceKind: "free" }, fieldsOfRead(read))).toEqual({
      price: null,
    });
  });
});

it("leaves alone what someone else changed while the form was open", () => {
  const seeded = fieldsOfRead(read);
  expect(changedFields({ ...seeded, about: "New." }, seeded)).toEqual({ about: "New." });
});
