import { earningsNote, earningsRows, refundAsk, saleLine } from "@foxing/client/earnings";
import {
  meetingMoneyDraft,
  meetingMoneyFrom,
  meetingMoneyLine,
  owesForMeeting,
} from "@foxing/client/money-forms";
import { meetingAnswers } from "@foxing/client/talk-words";
import type { ReadMeeting } from "@foxing/types";
import { expect, test } from "vitest";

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
  // Someone going since before the price keeps their place, and is asked for nothing.
  const since: ReadMeeting = { ...meeting({ dueCents: 800 }), myRsvp: "going" };
  expect(going(since)).toBe(true);
  expect(owesForMeeting(since, false)).toBe(false);
  expect(owesForMeeting(meeting({ dueCents: 800 }), false)).toBe(true);
  expect(owesForMeeting(meeting({ dueCents: 800 }), true)).toBe(false);
  // A share of a cost is paid after saying so.
  const share = { ...meeting({ dueCents: 800, costCents: 5000 }), myRsvp: "going" as const };
  expect(owesForMeeting(share, false)).toBe(true);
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
    refundedCents: 0,
    price: { cents: 1000, currency: "usd", kind: "once" },
    buyer: null,
  } as never;
  expect(saleLine(sale)).toBe("Gift · $10.00 · paid");
  expect(refundAsk(sale).body[1]).toBe("The place it paid for ends.");
});
