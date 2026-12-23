// A read in a line of plain words: who leads it, where it stands, what a seat costs.
import type { PostReaction, ProfileSummary, ReadCard, ReadPrice, TodayRead } from "@foxing/types";

/** A post's reactions as both apps show them: the mark on the button and the word a screen reader says. */
export const REACTION_WORDS: Record<PostReaction, { mark: string; label: string }> = {
  like: { mark: "👍", label: "Like" },
  love: { mark: "❤️", label: "Love" },
  laugh: { mark: "😄", label: "Funny" },
  wow: { mark: "😮", label: "Surprised" },
  sad: { mark: "😢", label: "Sad" },
  good_point: { mark: "★", label: "Good point" },
};

/** Beside the reader's own writing that is held for a person to look at. */
export const HELD_WORDS =
  "Only you can see this for now. A person looks at it before anyone else does.";

export const personName = (p: ProfileSummary | null) => p?.displayName ?? p?.username ?? "A reader";

export const money = (cents: number, currency: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(
    cents / 100,
  );

export function priceWords(price: ReadPrice | null): string {
  if (!price || price.kind === "group") return "Free";
  const amount = money(price.cents, price.currency);
  if (price.kind === "yearly") return `${amount} a year`;
  return price.kind === "monthly" ? `${amount} a month` : amount;
}

const STATE: Record<ReadCard["state"], string> = {
  draft: "Draft",
  open: "Not started",
  running: "Reading now",
  finished: "Finished",
  cancelled: "Called off", // codespell:ignore
};

/** `price` is what a seat costs where the line is shown: a phone app has its store's price, or null where none may be shown. */
export function readLine(read: ReadCard, price: string | null = priceWords(read.price)): string {
  const readers = `${read.seatsTaken} ${read.seatsTaken === 1 ? "reader" : "readers"}`;
  const state =
    read.state === "open" && read.startsOn ? `Starts ${read.startsOn}` : STATE[read.state];
  return [
    `Led by ${personName(read.leader)}`,
    state,
    readers,
    ...(price ? [price] : []),
    ...(read.adultsOnly ? ["For adults"] : []),
  ].join(" · ");
}

/** "From the leader: an intro and 2 notes." for the chapter a read shows today; null when the leader added nothing. */
export function fromLeader(t: Pick<TodayRead, "hasIntro" | "leaderNoteCount">): string | null {
  const added = [
    t.hasIntro ? "an intro" : null,
    t.leaderNoteCount > 0
      ? `${t.leaderNoteCount} ${t.leaderNoteCount === 1 ? "note" : "notes"}`
      : null,
  ].filter(Boolean);
  return added.length > 0 ? `From the leader: ${added.join(" and ")}.` : null;
}
