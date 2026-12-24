import { describe, expect, it } from "vitest";
import { NEW_READ, readInputFrom } from "@foxing/client/read-form";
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

describe("the form's fields, gathered from the FormData", () => {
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

  it("reads ticked boxes, the self pace and the private choice", () => {
    const fields = formFields(
      form({ pacing: "self", adultsOnly: "on", memberApproval: "on", visibility: "private" }),
    );
    expect(fields).toMatchObject({
      book: null,
      selfPaced: true,
      adultsOnly: true,
      memberApproval: true,
      visibility: "private",
      weekdays: [],
      priceKind: "free",
    });
  });

  it("keeps what was there for the fields a form leaves out", () => {
    const was = { ...NEW_READ, book: { id: "b1" }, adultsOnly: true, rules: "Be kind." };
    const fields = formFields(form({ title: "New" }), was, (name) => name === "title");
    expect(fields).toEqual({ ...was, title: "New" });
  });
});
