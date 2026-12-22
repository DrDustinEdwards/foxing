// A read in a line of plain words: who leads it, where it stands, what a seat costs.
import type { ProfileSummary, ReadCard, ReadPrice } from "@foxing/types";

export const personName = (p: ProfileSummary | null) => p?.displayName ?? p?.username ?? "A reader";

export function priceWords(price: ReadPrice | null): string {
  if (!price || price.kind === "group") return "Free";
  const amount = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: price.currency.toUpperCase(),
  }).format(price.cents / 100);
  return price.kind === "monthly" ? `${amount} a month` : amount;
}

const STATE: Record<ReadCard["state"], string> = {
  draft: "Draft",
  open: "Not started",
  running: "Reading now",
  finished: "Finished",
  cancelled: "Called off", // codespell:ignore
};

export function readLine(read: ReadCard): string {
  const readers = `${read.seatsTaken} ${read.seatsTaken === 1 ? "reader" : "readers"}`;
  const state =
    read.state === "open" && read.startsOn ? `Starts ${read.startsOn}` : STATE[read.state];
  const words = [`Led by ${personName(read.leader)}`, state, readers, priceWords(read.price)];
  return (read.adultsOnly ? [...words, "For adults"] : words).join(" · ");
}
