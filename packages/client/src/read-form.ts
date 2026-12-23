// The read's form, for the web and the phone: its fields as they are typed, checked, turned into what the API takes, and cut down
// to what its leader changed. Each app only gathers the fields (the web from a FormData, the phone from its state).
import type {
  CreateReadInput,
  ReadInfo,
  ReadPrice,
  SetPrice,
  UpdateReadInput,
} from "@foxing/types";

/** Said wherever a leader sets a price. */
export const REFUND_FEE = "A refund takes back your share and the card fee on it.";

export const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

/** The chosen book. Only its id is sent; the phone keeps the title and author to show. */
export type PickedBook = { id: string; title?: string; author?: string };

/** The form as it is typed: numbers, the day and the time are text until they are checked. */
export interface ReadFields {
  title: string;
  about: string;
  book: PickedBook | null;
  /** YYYY-MM-DD, or empty. */
  startsOn: string;
  /** HH:MM on a 24-hour clock. */
  openTime: string;
  selfPaced: boolean;
  weekdays: number[];
  chaptersPerOpening: string;
  visibility: "public" | "private";
  memberApproval: boolean;
  /** For adults: joining takes the 18-or-over confirm. */
  adultsOnly: boolean;
  seatLimit: string;
  priceKind: "free" | "once" | "monthly";
  /** US dollars, as typed: 5 or 5.50. */
  priceDollars: string;
  /** Asked of a person who joins: one question on each line. */
  joinQuestions: string;
  rules: string;
  welcome: string;
}

export const NEW_READ: ReadFields = {
  title: "",
  about: "",
  book: null,
  startsOn: "",
  openTime: "06:00",
  selfPaced: false,
  weekdays: EVERY_DAY,
  chaptersPerOpening: "1",
  visibility: "public",
  memberApproval: false,
  adultsOnly: false,
  seatLimit: "",
  priceKind: "free",
  priceDollars: "",
  joinQuestions: "",
  rules: "",
  welcome: "",
};

const setPrice = (p: ReadPrice | null): SetPrice | null =>
  p?.kind === "once" || p?.kind === "monthly" ? { ...p, kind: p.kind } : null;

export function fieldsOfRead(read: ReadInfo): ReadFields {
  const price = setPrice(read.price);
  return {
    title: read.title,
    about: read.about ?? "",
    book: read.book,
    startsOn: read.startsOn ?? "",
    openTime: read.openTime,
    selfPaced: read.selfPaced,
    weekdays: read.pace?.weekdays ?? EVERY_DAY,
    chaptersPerOpening: String(read.pace?.chaptersPerOpening ?? 1),
    visibility: read.visibility,
    memberApproval: read.memberApproval,
    adultsOnly: read.adultsOnly,
    seatLimit: read.seatLimit === null ? "" : String(read.seatLimit),
    // A class's price is its group's and is not set here: its form shows Free and, left alone, sends nothing.
    priceKind: price?.kind ?? "free",
    priceDollars: price ? dollars(price.cents) : "",
    joinQuestions: read.joinQuestions.join("\n"),
    rules: read.rules ?? "",
    welcome: read.welcome ?? "",
  };
}

const two = (n: number) => String(n).padStart(2, "0");

/** A real day of the calendar written YYYY-MM-DD. */
export function isDay(text: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const at = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return at.getUTCMonth() === Number(m[2]) - 1 && at.getUTCDate() === Number(m[3]);
}

/** HH:MM on a 24-hour clock. */
export const isTime = (text: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(text);

/** A moment as its text field holds it, on the phone's clock: YYYY-MM-DD HH:MM. */
export function momentText(at: number | null): string {
  if (at === null) return "";
  const d = new Date(at);
  const day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  return `${day} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** The moment a text field names on the phone's clock; null when empty, NaN when it is not a date and time. */
export function momentFrom(text: string): number | null {
  const typed = text.trim();
  if (!typed) return null;
  const [day = "", time = "", ...rest] = typed.split(/[ T]+/);
  if (rest.length > 0 || !isDay(day) || !isTime(time)) return Number.NaN;
  const [y, mo, d] = day.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  return new Date(y, mo - 1, d, h, mi).getTime();
}

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
/** A whole number as typed; NaN for anything else. */
export const whole = (text: string) =>
  /^\d+$/.test(text.trim()) ? Number(text.trim()) : Number.NaN;
export const within = (n: number, least: number, most: number) => n >= least && n <= most;
/** Dollars typed as 5, 5.5 or 5.50, in cents; NaN for anything else. */
export const cents = (text: string) =>
  /^\d+(\.\d{1,2})?$/.test(text.trim()) ? Math.round(Number(text.trim()) * 100) : Number.NaN;

/** Cents as a price box shows them: 5, or 5.50. */
export const dollars = (n: number) => (n % 100 ? (n / 100).toFixed(2) : String(n / 100));

/** What a seat costs, from the dollars typed, or why that is not a price. */
export const priceFrom = <K extends ReadPrice["kind"]>(kind: K, typed: string) =>
  within(cents(typed), 100, 1_000_000)
    ? { cents: cents(typed), currency: "usd", kind }
    : "The price is in US dollars, from 1 to 10000, like 5 or 5.50.";

export const JOINING_HELP = {
  rules: "Shown before joining. Joining agrees to them.",
  joinQuestions:
    "One question on each line, five at most. Only you and your co-leaders see the answers.",
  welcome: "Shown once to each person when they get their seat.",
};

/** Five questions of 200 characters, with the line breaks between them. */
export const QUESTIONS_MAX = 5 * 200 + 4;

/** The questions asked of a person who joins, one from each line, or why they may not be asked. */
export function questionsFrom(text: string): string[] | string {
  const questions = lines(text);
  if (questions.length > 5) return "Ask five questions at most, one on each line.";
  if (questions.some((q) => q.length > 200)) return "Keep each question to 200 characters.";
  return questions;
}

/** What the form may not send, in words for its leader; null when it may. A club's next book needs no title: the server names it. */
export function fieldsProblem(f: ReadFields, nextInClub = false): string | null {
  if (!nextInClub && !f.title.trim()) return "Give the read a title.";
  if (f.startsOn.trim() && !isDay(f.startsOn.trim()))
    return "The first day is not a date. Write it as YYYY-MM-DD, like 2027-01-15.";
  if (!isTime(f.openTime.trim()))
    return "The time is not a time. Write it as HH:MM on a 24-hour clock, like 06:00.";
  if (!f.selfPaced && f.weekdays.length === 0) return "Tick a day or more for chapters to open on.";
  if (!f.selfPaced && !within(whole(f.chaptersPerOpening), 1, 50))
    return "Chapters each time is a number from 1 to 50.";
  if (f.seatLimit.trim() && !within(whole(f.seatLimit), 1, 2000))
    return "The seat limit is a number from 1 to 2000, or empty for no limit.";
  const price = f.priceKind === "free" ? null : priceFrom(f.priceKind, f.priceDollars);
  if (typeof price === "string") return price;
  const questions = questionsFrom(f.joinQuestions);
  return typeof questions === "string" ? questions : null;
}

type Sent = UpdateReadInput & { title: string };

/** The form's fields as the API takes them. A cleared field is null, which an update reads as "clear it"; a new read leaves those out. */
export function readInputFrom(f: ReadFields): Sent {
  return {
    title: f.title.trim(),
    about: f.about.trim() || null,
    bookId: f.book?.id || undefined,
    startsOn: f.startsOn.trim() || null,
    openTime: f.openTime.trim() || undefined,
    selfPaced: f.selfPaced,
    pace: f.selfPaced
      ? undefined
      : {
          chaptersPerOpening: whole(f.chaptersPerOpening) || 1,
          weekdays: EVERY_DAY.filter((day) => f.weekdays.includes(day)),
        },
    visibility: f.visibility,
    memberApproval: f.memberApproval,
    adultsOnly: f.adultsOnly,
    seatLimit: whole(f.seatLimit) || null,
    price:
      f.priceKind === "free"
        ? null
        : { cents: cents(f.priceDollars), currency: "usd", kind: f.priceKind },
    joinQuestions: lines(f.joinQuestions),
    rules: f.rules.trim() || null,
    welcome: f.welcome.trim() || null,
  };
}

/** Only the fields the leader changed: an old form left open does not write back what someone else has since changed. */
export function changedFields(f: ReadFields, read: ReadInfo): UpdateReadInput {
  const was = readInputFrom(fieldsOfRead(read));
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return Object.fromEntries(
    Object.entries(readInputFrom(f)).filter(([key, value]) => !same(value, was[key as keyof Sent])),
  );
}

/** A new read takes no nulls: an empty field is left out. */
export function newReadFrom(f: ReadFields, timezone: string): CreateReadInput {
  const { title, ...rest } = readInputFrom(f);
  const empty = (value: unknown) => value === null || (Array.isArray(value) && value.length === 0);
  const kept = Object.fromEntries(Object.entries(rest).filter(([, value]) => !empty(value)));
  return { title, ...(kept as Partial<Omit<CreateReadInput, "title" | "timezone">>), timezone };
}
