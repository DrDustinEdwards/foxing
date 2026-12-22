// A read in a line of plain words: who leads it, where it stands, what a seat costs.
import type { ProfileSummary, ReadCard, ReadPrice } from "@foxing/types";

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
