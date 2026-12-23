// What a read or club has earned, in the words both apps show it with.
import type { OrderStatus, ReadEarnings } from "@foxing/types";
import { money, personName } from "./read-words";

const ORDER_WORDS: Record<OrderStatus, string> = {
  pending: "not paid yet",
  paid: "paid",
  past_due: "payment failed",
  cancelled: "canceled", // codespell:ignore
  refunded: "refunded",
  disputed: "disputed",
  expired: "expired",
};

export type Sale = ReadEarnings["orders"][number];

/** The sum, row by row, ending in the leader's own. A row that is taken off and is nothing is left out. */
export function earningsRows(
  total: ReadEarnings,
  writer?: boolean,
): { label: string; amount: string; total?: true }[] {
  const usd = (cents: number) => money(cents, total.currency);
  const taken: [string, number][] = [
    ["Card fees", total.cardFeeCents],
    ["Foxing's fee", total.foxingFeeCents],
    ["Not settled yet", total.unsettledCents],
    ["Refunds and their fees", total.takenBackCents],
  ];
  return [
    { label: writer ? "Paying members" : "Seats paid for", amount: String(total.paidSeats) },
    { label: "Readers paid", amount: usd(total.grossCents) },
    ...taken
      .filter(([, cents]) => cents)
      .map(([label, cents]) => ({ label, amount: `−${usd(cents)}` })),
    { label: "Yours", amount: usd(total.netCents), total: true },
  ];
}

export const earningsNote = (total: ReadEarnings) =>
  [
    total.refundedCents
      ? `Readers were given back ${money(total.refundedCents, total.currency)}.`
      : null,
    total.recoveredCents
      ? `Recovered for you after a card failed: ${money(total.recoveredCents, total.currency)}.`
      : null,
    "A payment settles a few minutes after it is made.",
  ]
    .filter(Boolean)
    .join(" ");

/** What was bought, where it is not a seat, what was paid and where that stands: "Gift · $10.00 · paid". */
export const saleLine = (o: Sale, writer?: boolean) =>
  [
    o.price.kind === "share"
      ? "Shared cost"
      : {
          seat: null,
          plus: null,
          gift: "Gift",
          ticket: "Ticket",
          give: writer ? "Support" : "Donation",
          book: o.book?.title ?? "Ebook",
        }[o.kind],
    `${money(o.price.cents * o.seatCount, o.price.currency)}${o.seatCount > 1 ? ` for ${o.seatCount} seats` : ""}`,
    ORDER_WORDS[o.status],
    o.refundedCents ? `${money(o.refundedCents, o.price.currency)} refunded` : null,
  ]
    .filter(Boolean)
    .join(" · ");

/** The question before a refund: whose, and what it does besides returning the money. */
export function refundAsk(o: Sale): { title: string; body: string[] } {
  const again = o.price.kind === "monthly" || o.price.kind === "yearly";
  const ends = {
    ticket: "They are marked as not going.",
    give: null,
    book: "They can no longer open the book on Foxing.",
    gift: "The place it paid for ends.",
    seat: again
      ? `Their newest payment is returned and the ${o.price.kind} payment stops.`
      : "Their seat ends.",
    plus: null,
  }[o.kind];
  return {
    title: `Refund ${personName(o.buyer)}?`,
    body: [
      "The money goes back to their card, and your share of it is taken back from what you are owed.",
      ...(ends ? [ends] : []),
    ],
  };
}
