import type { ReadInfo } from "@foxing/types";
import { describe, expect, it } from "vitest";
import { changedFields, fieldsProblem, newReadFrom, readFieldsFrom } from "../app/lib/read-form";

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
  adultsOnly: false,
  seatLimit: null,
  price: null,
} as ReadInfo;

describe("the read's form", () => {
  it("reads its fields as the API takes them", () => {
    expect(readFieldsFrom(form({ ...paced, priceKind: "monthly", priceDollars: "6.5" }))).toEqual({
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
    });
  });

  it("a new read leaves empty fields out and takes its leader's zone", () => {
    const input = newReadFrom(
      form({ title: "Later", pacing: "self", priceKind: "free" }),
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
    expect(changedFields(form(paced), read)).toEqual({});
    expect(changedFields(form({ ...paced, seatLimit: "30", about: "" }), read)).toEqual({
      seatLimit: 30,
      about: null,
    });
    // A read whose price the form cannot show (a class) is not made free by saving something else.
    expect(changedFields(form({ ...paced, title: "Emma" }), read)).toEqual({ title: "Emma" });
    expect(changedFields(form({ ...paced, pacing: "self" }), read)).toEqual({ selfPaced: true });
    expect(changedFields(form({ ...paced, adultsOnly: "on" }), read)).toEqual({ adultsOnly: true });
  });

  it("refuses a paced read with no day ticked", () => {
    const { weekday1: _a, weekday4: _b, ...noDays } = paced;
    expect(fieldsProblem(readFieldsFrom(form(noDays)))).toMatch(/Tick a day/);
    expect(fieldsProblem(readFieldsFrom(form(paced)))).toBeNull();
  });
});
