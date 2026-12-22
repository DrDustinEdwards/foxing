// A read in a line of plain words: who leads it, where it stands, what a seat costs, and how its money stands.
import type { OrderStatus, ProfileSummary, ReadCard, ReadInfo, ReadPrice } from "@foxing/types";

export const personName = (p: ProfileSummary | null) => p?.displayName ?? p?.username ?? "A reader";

export const money = (cents: number, currency: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(
    cents / 100,
  );

export function priceWords(price: ReadPrice | null): string {
  if (!price || price.kind === "group") return "Free";
  const amount = money(price.cents, price.currency);
  return price.kind === "monthly" ? `${amount} a month` : amount;
}

const STATE: Record<ReadCard["state"], string> = {
  draft: "Draft",
  open: "Not started",
  running: "Reading now",
  finished: "Finished",
  cancelled: "Called off", // codespell:ignore
};

/** `price` is false where a seat's price may not be shown: a phone whose store country does not allow it. */
export function readLine(read: ReadCard, price = true): string {
  const readers = `${read.seatsTaken} ${read.seatsTaken === 1 ? "reader" : "readers"}`;
  const state =
    read.state === "open" && read.startsOn ? `Starts ${read.startsOn}` : STATE[read.state];
  return [
    `Led by ${personName(read.leader)}`,
    state,
    readers,
    ...(price ? [priceWords(read.price)] : []),
  ].join(" · ");
}

/** A seat's order, as the leader's earnings list says it. */
export const ORDER_WORDS: Record<OrderStatus, string> = {
  pending: "not paid yet",
  paid: "paid",
  past_due: "payment failed",
  cancelled: "canceled", // codespell:ignore
  refunded: "refunded",
  disputed: "disputed",
  expired: "expired",
};

/** Whether Stripe can pay the leader. */
export const PAYOUTS_WORDS = {
  none: "Not set up yet.",
  incomplete: "Stripe is not ready to pay you yet. Continue to see if it needs anything.",
  enabled: "Set up. Stripe can pay you.",
  restricted: "Stripe has paused payouts until you give it what it asks for.",
};

/** One payout, by Stripe's own word for where it is; a word not here is shown as Stripe sent it. */
export const PAYOUT_WORDS: Record<string, string> = {
  pending: "on its way",
  in_transit: "on its way",
  paid: "paid",
  failed: "failed",
  canceled: "canceled",
};

export type ReadEnding = "finish" | "cancel" | "delete";

/** The ways a leader ends a read, as each is asked before it is done. */
export const READ_ENDINGS: Record<ReadEnding, { title: string; body: string[]; action: string }> = {
  finish: {
    title: "Finish this read?",
    body: [
      "No more chapters open and nobody new can join, unless it is self-paced.",
      "Its readers keep the book, their notes and the talk.",
    ],
    action: "Finish the read",
  },
  cancel: {
    title: "Cancel this read?",
    body: [
      "Every seat ends now and the readers are told.",
      "Paying readers are refunded for the chapters that had not opened.",
      "This cannot be undone.",
    ],
    action: "Cancel the read",
  },
  delete: {
    title: "Delete this draft?",
    body: ["The draft and its schedule are deleted. This cannot be undone."],
    action: "Delete the draft",
  },
};

/** Finish and cancel end a published read; a draft is deleted. */
export const readEndings = (read: ReadInfo): ReadEnding[] =>
  read.publishedAt ? ["finish", "cancel"] : ["delete"];
