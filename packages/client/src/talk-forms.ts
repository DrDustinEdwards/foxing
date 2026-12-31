// The meeting's and the poll's forms, for the website and the phone: their choices, and what was entered turned into what the API takes.
// Each app only gathers the fields. Its own entry, loaded with a form.
import {
  type CreatePollInput,
  MAX_POLL_OPTIONS,
  type MeetingFields,
  type MeetingRead,
  type MeetingRepeat,
  type ReadMeeting,
  type WantedBook,
} from "@foxing/types";
import { whole } from "./read-form";

export { MAX_POLL_OPTIONS };

type Options<T extends string> = readonly { value: T; label: string }[];

export const MEETING_KINDS: Options<MeetingFields["meetingType"]> = [
  { value: "virtual", label: "Online" },
  { value: "in_person", label: "In person" },
  { value: "hybrid", label: "In person and online" },
];
export const MEETING_REPEATS: Options<MeetingRepeat | ""> = [
  { value: "", label: "Does not repeat" },
  { value: "weekly", label: "Every week" },
  { value: "biweekly", label: "Every two weeks" },
  { value: "monthly", label: "Every month" },
];
export const REPEAT_HELP = "A repeat sets this meeting and the next three.";
export const HOST_HELP = "The host can change the meeting and call it off.";

/** The meeting's form as it is typed; a field left empty is "". */
export interface MeetingDraft {
  title: string;
  about: string;
  startsAt: number | null;
  endsAt: number | null;
  kind: MeetingFields["meetingType"];
  place: string;
  address: string;
  link: string;
  limit: string;
  hostId: string;
  readId: string;
  from: string;
  to: string;
}

export const meetingDraft = (m?: ReadMeeting, startsAt: number | null = null): MeetingDraft => ({
  title: m?.title ?? "",
  about: m?.description ?? "",
  startsAt: m?.meetingDate ?? startsAt,
  endsAt: m?.endDate ?? null,
  kind: (m?.meetingType as MeetingDraft["kind"] | undefined) ?? "virtual",
  place: m?.locationName ?? "",
  address: m?.locationAddress ?? "",
  link: m?.locationUrl ?? "",
  limit: m?.rsvpLimit ? String(m.rsvpLimit) : "",
  hostId: m?.host?.id ?? "",
  readId: m?.discusses?.readId ?? "",
  from: m?.discusses?.fromChapterId ?? "",
  to: m?.discusses?.toChapterId ?? "",
});

/** The read a meeting discusses: the one picked, or the only one there is. */
export const discussedRead = (reads: MeetingRead[], readId: string) =>
  reads.find((r) => r.id === readId) ?? (reads.length === 1 ? reads[0] : undefined);

/** The form as the API takes it, or in words what is missing. `read` is the one `discussedRead` found. */
export function meetingFieldsFrom(d: MeetingDraft, read?: MeetingRead): MeetingFields | string {
  if (!d.title.trim()) return "Say what the meeting is.";
  // A blank or unreadable date is refused, not turned into "now".
  if (d.startsAt === null) return "Give the date and time.";
  if (d.endsAt !== null && d.endsAt <= d.startsAt) return "The meeting ends after it starts.";
  if (d.limit.trim() && !(whole(d.limit) >= 1))
    return "The most people is a whole number from 1, or empty for no limit.";
  const text = (value: string) => value.trim() || null;
  const from = read && text(d.from);
  return {
    title: d.title.trim(),
    description: text(d.about),
    meetingDate: d.startsAt,
    endDate: d.endsAt,
    meetingType: d.kind,
    locationName: d.kind === "virtual" ? null : text(d.place),
    locationAddress: d.kind === "virtual" ? null : text(d.address),
    locationUrl: d.kind === "in_person" ? null : text(d.link),
    rsvpLimit: whole(d.limit) || null,
    hostId: text(d.hostId),
    discussesReadId: from ? read.id : null,
    fromChapterId: from || null,
    toChapterId: from ? (text(d.to) ?? from) : null,
  };
}

/** An edit saved before the club's reads arrived offered no chapters, so what the meeting discusses is left as it was. */
export function meetingChanges(
  fields: MeetingFields,
  readsLoaded: boolean,
): Partial<MeetingFields> {
  const { discussesReadId: _read, fromChapterId: _from, toChapterId: _to, ...rest } = fields;
  return readsLoaded ? fields : rest;
}

export type PollKind = "text" | "books" | "dates" | "yesno";
export type PollVoting = "single" | "irv" | "several";
export const POLL_KINDS: Options<PollKind> = [
  { value: "books", label: "Books" },
  { value: "dates", label: "Dates for a meeting" },
  { value: "yesno", label: "Yes or no" },
  { value: "text", label: "Anything else" },
];
export const POLL_VOTING: Options<PollVoting> = [
  { value: "single", label: "One choice each" },
  { value: "irv", label: "Ranked: put the choices in order" },
  { value: "several", label: "Pick several" },
];
export const POLL_HELP = {
  books: "When the poll closes, the club starts reading the winner. Every member gets a seat.",
  ranked:
    "The choice with the fewest first places is struck out and its ballots move to their next choice, until one has more than half.",
  closes:
    "The poll closes itself then. Leave it empty to close it yourself. Votes are secret: nobody sees who chose what.",
};

export interface PollDraft {
  title: string;
  kind: PollKind;
  voting: PollVoting;
  books: { id: string; title?: string }[];
  /** The typed choices, empty ones included. */
  texts: string[];
  dates: (number | null)[];
  /** How many a pick-several ballot takes. */
  most: number;
  closesAt: number | null;
}

/** The form as the API takes it, or in words what is missing. `dateWords` names a date on the screen's own clock. */
export function pollInputFrom(
  d: PollDraft,
  dateWords: (at: number) => string,
): CreatePollInput | string {
  if (!d.title.trim()) return "Give the poll a question.";
  const choices: Record<PollKind, () => CreatePollInput["options"]> = {
    books: () => d.books.map((b) => ({ id: b.id, label: b.title ?? "", bookId: b.id })),
    yesno: () => [
      { id: "yes", label: "Yes" },
      { id: "no", label: "No" },
    ],
    dates: () =>
      d.dates.flatMap((at, i) =>
        at === null ? [] : [{ id: `o${i}`, label: dateWords(at), startsAt: at }],
      ),
    text: () =>
      d.texts.flatMap((typed, i) => (typed.trim() ? [{ id: `o${i}`, label: typed.trim() }] : [])),
  };
  const options = choices[d.kind]();
  if (options.length < 2) return "Give at least two choices.";
  // A yes or no is always one choice each.
  const voting = d.kind === "yesno" ? "single" : d.voting;
  if (voting === "several" && !(d.most >= 2 && d.most <= options.length))
    return "Let each person pick 2 or more, and no more than there are choices.";
  return {
    title: d.title.trim(),
    pollType: voting === "irv" ? "irv" : "single",
    ...(voting === "several" && { maxChoices: d.most }),
    options,
    ...(d.closesAt !== null && { closesAt: d.closesAt }),
  };
}

/** "Make a poll from these": a ranked poll of the club's want list. */
export const pollFromWanted = (want: WantedBook[]): CreatePollInput => ({
  title: "Which book next?",
  pollType: "irv",
  options: want.slice(0, MAX_POLL_OPTIONS).map(({ book }) => ({
    id: book.id,
    label: `${book.title} by ${book.author}`.slice(0, 240),
    bookId: book.id,
  })),
});
