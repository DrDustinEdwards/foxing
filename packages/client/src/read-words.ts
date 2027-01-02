// A read in a line of plain words: who leads it, where it stands, what a seat costs.
import { personName } from "@foxing/types";
import type { ClubHandover, PostReaction, ReadCard, ReadPrice, TodayRead } from "@foxing/types";

/** A post's reactions as both apps show them: the mark on the button and the word a screen reader says. */
export const REACTION_WORDS: Record<PostReaction, { mark: string; label: string }> = {
  like: { mark: "👍", label: "Like" },
  love: { mark: "❤️", label: "Love" },
  laugh: { mark: "😄", label: "Funny" },
  wow: { mark: "😮", label: "Surprised" },
  sad: { mark: "😢", label: "Sad" },
  good_point: { mark: "★", label: "Good point" },
};

/** A printed page, for a page count or a pace in pages. */
export const WORDS_PER_PAGE = 250;
/** A usual reader's pace, for a reading time where theirs is not known: the pace the chapter minutes are counted at. */
export const WORDS_PER_MINUTE = 238;

/**
 * "11 minutes", "about 1 hour", "about 1½ hours", "about 4 hours": minutes under an hour, then hours, so a shelf never sets
 * "66 minutes" beside "about 2 hours". Half hours are kept under three hours, where they are a real share of the time.
 */
export const readingTime = (minutes: number) => {
  if (minutes < 60) return count(minutes, "minute");
  const halves = Math.round(minutes / 30);
  if (halves === 2) return "about 1 hour";
  return halves < 6 && halves % 2
    ? `about ${(halves - 1) / 2}½ hours`
    : `about ${Math.round(minutes / 60)} hours`;
};

/** "1 book", "2 books". */
export const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

export { personName };

export const money = (cents: number, currency: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(
    cents / 100,
  );

export function priceWords(price: ReadPrice | null): string {
  if (!price) return "Free";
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

/** "Starts January 5, 2027". A start day has no time of day, so it is worded in UTC and reads the same everywhere. */
export const startsOn = (day: string) =>
  `Starts ${new Date(day).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" })}`;

/** `price` is what a seat costs where the line is shown: a phone app has its store's price, or null where none may be shown. A read without a price says nothing of it. */
export function readLine(read: ReadCard, price: string | null = priceWords(read.price)): string {
  const readers = count(read.seatsTaken, "reader");
  const state = read.state === "open" && read.opensOn ? startsOn(read.opensOn) : STATE[read.state];
  return [
    `Led by ${personName(read.leader)}`,
    state,
    readers,
    ...(price && read.price ? [price] : []),
    ...(read.adultsOnly ? ["For adults"] : []),
  ].join(" · ");
}

/** "From the leader: an intro and 2 notes." for the chapter a read shows today; null when the leader added nothing. */
export function fromLeader(t: Pick<TodayRead, "hasIntro" | "leaderNoteCount">): string | null {
  const added = [
    t.hasIntro ? "an intro" : null,
    t.leaderNoteCount > 0 ? count(t.leaderNoteCount, "note") : null,
  ].filter(Boolean);
  return added.length > 0 ? `From the leader: ${added.join(" and ")}.` : null;
}

export function timeOfDay(hour: number): string {
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

/** "The next chapter opens Wednesday at 6:00 AM.", on the clock of the device that shows it; null when none is to come. */
export function opensLine(t: Pick<TodayRead, "chapter" | "nextOpensAt">): string | null {
  if (t.nextOpensAt === null) return null;
  const at = new Date(t.nextOpensAt);
  const day = at.toLocaleDateString(undefined, { weekday: "long" });
  const time = at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return `${t.chapter ? "The next chapter opens" : "The first chapter opens"} ${day} at ${time}.`;
}

/** What happens to a read or club nobody takes over when its leader deletes their account; null when somebody does. */
export function endsWithAccount(club: ClubHandover, successor: string | null): string | null {
  if (successor) return null;
  const refund = club.refundCents
    ? ` Its readers are given back ${money(club.refundCents, "usd")}.`
    : "";
  if (club.outcome === "keep") return `It is finished, and it goes with your account.${refund}`;
  return `${club.candidates.length ? "It" : "Nobody can take it over, so it"} is deleted with your account.${refund}`;
}
