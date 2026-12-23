import type { ReadInfo } from "@foxing/types";
import { describe, expect, it } from "vitest";
import {
  changedFields,
  fieldsOfRead,
  fieldsProblem,
  isDay,
  isTime,
  momentFrom,
  momentText,
  newReadFrom,
  readInputFrom,
} from "@foxing/client/read-form";
import { splitByPages } from "@foxing/client/lead";
import { formFields } from "../app/lib/read-form";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const paced = {
  title: "Emma in spring",
  about: "Slowly.",
  bookId: "b1",
  startsOn: "2031-03-03",
  openTime: "06:00",
  pacing: "paced",
  weekday1: "on",
  weekday4: "on",
  chaptersPerOpening: "2",
  visibility: "public",
  seatLimit: "",
  priceKind: "free",
  joinQuestions: " Why this book? \n\n",
  rules: "Be kind.",
};

const read = {
  title: "Emma in spring",
  about: "Slowly.",
  book: { id: "b1" },
  startsOn: "2031-03-03",
  openTime: "06:00",
  selfPaced: false,
  pace: { chaptersPerOpening: 2, weekdays: [1, 4] },
  visibility: "public",
  memberApproval: false,
  joinQuestions: ["Why this book?"],
  rules: "Be kind.",
  welcome: null,
  adultsOnly: false,
  seatLimit: null,
  price: null,
} as ReadInfo;

describe("the read's form", () => {
  it("reads its fields as the API takes them", () => {
    expect(
      readInputFrom(formFields(form({ ...paced, priceKind: "monthly", priceDollars: "6.5" }))),
    ).toEqual({
      title: "Emma in spring",
      about: "Slowly.",
      bookId: "b1",
      startsOn: "2031-03-03",
      openTime: "06:00",
      selfPaced: false,
      pace: { chaptersPerOpening: 2, weekdays: [1, 4] },
      visibility: "public",
      memberApproval: false,
      adultsOnly: false,
      seatLimit: null,
      price: { cents: 650, currency: "usd", kind: "monthly" },
      joinQuestions: ["Why this book?"],
      rules: "Be kind.",
      welcome: null,
    });
  });

  it("a new read leaves empty fields out and takes its leader's zone", () => {
    const input = newReadFrom(
      formFields(form({ title: "Later", pacing: "self", priceKind: "free" })),
      "Asia/Tokyo",
    );
    expect(input).toEqual({
      title: "Later",
      selfPaced: true,
      visibility: "public",
      memberApproval: false,
      adultsOnly: false,
      timezone: "Asia/Tokyo",
    });
  });

  it("an edit sends only what changed, so an old form does not undo someone else's change", () => {
    expect(changedFields(formFields(form(paced)), read)).toEqual({});
    expect(
      changedFields(
        formFields(form({ ...paced, joinQuestions: "", rules: "", welcome: "Hello." })),
        read,
      ),
    ).toEqual({ joinQuestions: [], rules: null, welcome: "Hello." });
    expect(changedFields(formFields(form({ ...paced, seatLimit: "30", about: "" })), read)).toEqual(
      {
        seatLimit: 30,
        about: null,
      },
    );
    expect(changedFields(formFields(form({ ...paced, title: "Emma" })), read)).toEqual({
      title: "Emma",
    });
    expect(changedFields(formFields(form({ ...paced, pacing: "self" })), read)).toEqual({
      selfPaced: true,
    });
    expect(changedFields(formFields(form({ ...paced, adultsOnly: "on" })), read)).toEqual({
      adultsOnly: true,
    });
    // A read whose price the form cannot show (a class) is not made free by saving something else.
    const group = { ...read, price: { cents: 9000, currency: "usd", kind: "group" } } as ReadInfo;
    expect(fieldsOfRead(group).priceKind).toBe("free");
    expect(changedFields(formFields(form({ ...paced, title: "Emma" })), group)).toEqual({
      title: "Emma",
    });
  });

  it("refuses a paced read with no day ticked", () => {
    const { weekday1: _a, weekday4: _b, ...noDays } = paced;
    expect(fieldsProblem(formFields(form(noDays)))).toMatch(/Tick a day/);
    expect(fieldsProblem(formFields(form(paced)))).toBeNull();
  });

  it("refuses what is not a title, a day, a time, a count or a price", () => {
    const wrong = (change: Record<string, string>) =>
      fieldsProblem(formFields(form({ ...paced, ...change })));
    expect(wrong({ title: " " })).toMatch(/title/);
    expect(wrong({ startsOn: "2031-02-30" })).toMatch(/first day/);
    expect(wrong({ openTime: "24:00" })).toMatch(/time/);
    expect(wrong({ chaptersPerOpening: "0" })).toMatch(/Chapters each time/);
    expect(wrong({ seatLimit: "2001" })).toMatch(/seat limit/);
    expect(wrong({ priceKind: "once", priceDollars: "0.50" })).toMatch(/price/);
    expect(wrong({ priceKind: "once", priceDollars: "5.555" })).toMatch(/price/);
    expect(wrong({ priceKind: "monthly", priceDollars: "5.5" })).toBeNull();
    // From one dollar to ten thousand, as the web's own field allows.
    expect(wrong({ priceKind: "once", priceDollars: "0.99" })).toMatch(/price/);
    expect(wrong({ priceKind: "once", priceDollars: "1" })).toBeNull();
    expect(wrong({ priceKind: "once", priceDollars: "10000" })).toBeNull();
    expect(wrong({ priceKind: "once", priceDollars: "10000.01" })).toMatch(/price/);
  });

  it("an edit sends a changed price in cents, and null when the read is made free", () => {
    const priced = { ...read, price: { cents: 500, currency: "usd", kind: "once" } } as ReadInfo;
    const typed = fieldsOfRead(priced);
    expect(changedFields(typed, priced)).toEqual({});
    expect(changedFields({ ...typed, priceDollars: "7" }, priced)).toEqual({
      price: { cents: 700, currency: "usd", kind: "once" },
    });
    expect(changedFields({ ...typed, priceKind: "free" }, priced)).toEqual({ price: null });
  });
});

describe("days, times and moments as they are typed", () => {
  it("takes a real day and a 24-hour time, and refuses the rest", () => {
    expect(isDay("2027-01-15")).toBe(true);
    expect(isDay("2027-02-30")).toBe(false);
    expect(isDay("15/01/2027")).toBe(false);
    expect(isTime("23:59")).toBe(true);
    expect(isTime("24:00")).toBe(false);
  });

  it("reads a moment back as it was written, empty as none and nonsense as not a date", () => {
    const at = momentFrom("2027-01-15 06:30");
    expect(momentText(at)).toBe("2027-01-15 06:30");
    expect(momentFrom("2027-01-15T06:30")).toBe(at);
    expect(momentFrom("  ")).toBeNull();
    expect(momentText(null)).toBe("");
    expect(momentFrom("tomorrow")).toBeNaN();
    expect(momentFrom("2027-01-15 06:30 pm")).toBeNaN();
  });
});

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
