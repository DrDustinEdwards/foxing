// What a read's and a book club's page says of its meetings, polls, posts and people, in words for the website and the phone. Each app
// draws it its own way. Its own entry, outside the barrel.
import type {
  ClubShelf,
  ClubYear,
  ClubRecordBook,
  GroupBell,
  MeetingPerson,
  MeetingPrep,
  NextHost,
  PollOption,
  ReadMeeting,
  ReadPageChapter,
  ReadPerson,
  ReadPoll,
  ReadPostItem,
  ReadRatings,
  ReadTogether,
  RsvpAnswer,
  WithFriends,
} from "@foxing/types";
import { personName, count } from "./read-words";

const line = (...parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(" · ");

// Meetings

const REPEATS = { weekly: "Every week", biweekly: "Every two weeks", monthly: "Every month" };
const ANSWERS = [
  ["going", "Going"],
  ["maybe", "Maybe"],
  ["not_going", "Can't"],
] as const satisfies readonly (readonly [RsvpAnswer, string])[];

export const WAITLISTED_WORDS =
  "You are on the waiting list. If a place opens you get it, and Foxing tells you.";

/**
 * The answers a person can give, as buttons: which is theirs, and "going" to a full meeting named for what it does. Where a
 * ticket is sold, buying it is what says "going", so that is no answer to give before; the leader (`owner`), who never pays, gives it.
 */
export function meetingAnswers(m: ReadMeeting, owner = false) {
  const ticket =
    !!m.money && !m.money.costCents && !m.money.myOrderId && !owner && m.myRsvp !== "going";
  const full = m.rsvpLimit !== null && m.rsvps.going >= m.rsvpLimit;
  const mine = m.myRsvp === "waitlisted" ? "going" : m.myRsvp;
  return ANSWERS.filter(([status]) => status !== "going" || !ticket).map(([status, label]) => ({
    status,
    label: status === "going" && full && m.myRsvp !== "going" ? "Join the waiting list" : label,
    mine: mine === status,
  }));
}

/** How often it repeats, who hosts it, and the chapters it discusses. */
export function meetingLine({ repeat, host, discusses: d }: ReadMeeting): string {
  return line(
    repeat && REPEATS[repeat],
    host && `Hosted by ${host.name}`,
    d && `Discusses ${d.from}${d.from === d.to ? "" : ` to ${d.to}`}`,
  );
}

export const meetingPlace = (m: ReadMeeting) =>
  [m.locationName, m.locationAddress].filter(Boolean).join(", ");

/** "7 of 10 have finished Chapter 12." */
export const readyWords = (r: NonNullable<MeetingPrep["ready"]>) =>
  `${r.finished} of ${r.of} have finished ${r.chapterTitle}.`;

/** Whose turn it is to host, and why. */
export const turnWords = (next: NextHost, mine: boolean) =>
  `${mine ? "It is your turn to host" : `${next.name} is next to host`}${
    next.hosted === 0
      ? ": no meeting hosted yet."
      : `: ${next.hosted} hosted, and the longest since a turn.`
  }`;

export const placesLine = ({ rsvpLimit, rsvps }: ReadMeeting) =>
  line(
    rsvpLimit === null ? `${rsvps.going} going` : `${rsvps.going} of ${rsvpLimit} places taken`,
    rsvps.maybe > 0 && `${rsvps.maybe} maybe`,
    rsvps.waitlisted > 0 && `${rsvps.waitlisted} waiting`,
  );

/** "Going: Ann (the wine), Ben": who answered, with what each brings. */
export function answeredLines(m: ReadMeeting): string[] {
  const names = (people: MeetingPerson[]) =>
    people.map((p) => (p.bringing ? `${p.name} (${p.bringing})` : p.name)).join(", ");
  return (
    [
      ["Going", m.going],
      ["Maybe", m.maybe],
      ["Waiting", m.waiting],
    ] as const
  ).flatMap(([label, people]) => (people.length ? [`${label}: ${names(people)}`] : []));
}

/** A meeting is over at its end, or two hours in when it has none. */
export const meetingOver = (m: Pick<ReadMeeting, "meetingDate" | "endDate">, now: number) =>
  (m.endDate ?? m.meetingDate + 7_200_000) < now;

/**
 * The meetings ahead, then the past ones, newest first. One called off stays in view until its time has passed, so nobody turns
 * up.
 */
export function splitMeetings(meetings: ReadMeeting[], now: number) {
  const over = (m: ReadMeeting) => meetingOver(m, now);
  return {
    upcoming: meetings.filter((m) => !over(m)),
    past: meetings.filter((m) => over(m) && !m.isCancelled).reverse(),
  };
}

// Polls

/** How a poll is voted on, and by how many so far. */
export function pollLine(poll: ReadPoll): string {
  const how =
    poll.pollType === "irv"
      ? "Ranked choice"
      : poll.maxChoices
        ? `Pick up to ${poll.maxChoices}`
        : "One choice each";
  return line(how, count(poll.voteCount, "vote"), "votes are secret");
}

/** A ballot of several choices: how many it takes, and the line over it. Null on a one-choice poll, voted on by pressing the choice. */
export function pollBallot(poll: ReadPoll): { ranked: boolean; most: number; help: string } | null {
  if (poll.pollType === "irv")
    return {
      ranked: true,
      most: poll.options.length,
      help: "Press the choices in the order you want them, best first. Press one again to take it out.",
    };
  return poll.maxChoices
    ? { ranked: false, most: poll.maxChoices, help: `Choose up to ${poll.maxChoices}.` }
    : null;
}

/** A choice pressed on such a ballot: added at the end, or taken out. */
export const pressed = <T extends string>(ballot: T[], id: T, most: number): T[] =>
  ballot.includes(id)
    ? ballot.filter((x) => x !== id)
    : ballot.length < most
      ? [...ballot, id]
      : ballot;

/**
 * How a closed poll came out: the words, the choices that led at the end (more than one on a tie, where the leaders choose), and who
 * was struck out in each round of a ranked poll.
 */
export function pollOutcome(poll: ReadPoll) {
  const { result, options } = poll;
  if (!result) return null;
  const name = (id: string) => options.find((o) => o.id === id)?.label ?? "";
  const last = result.rounds.at(-1)?.counts ?? {};
  const top = Math.max(0, ...Object.values(last));
  const winners: PollOption[] = result.winnerId
    ? options.filter((o) => (result.isTie ? last[o.id] === top : o.id === result.winnerId))
    : [];
  const labels = winners.map((o) => o.label).join(" and ");
  return {
    words:
      winners.length === 0
        ? "Nobody voted."
        : result.isTie
          ? `A tie: ${labels}.`
          : `${labels} won.`,
    winners,
    rounds:
      poll.pollType === "irv" && result.rounds.length > 1
        ? result.rounds.map(
            ({ counts, eliminatedId }, i) =>
              `Round ${i + 1}: ${Object.entries(counts)
                .map(([id, n]) => `${name(id)} ${n}`)
                .join(", ")}.${eliminatedId ? ` ${name(eliminatedId)} is out.` : ""}`,
          )
        : [],
  };
}

// Posts

/**
 * Answers sit under the post they answer, one step in: an answer to an answer joins the same run. One whose post is not in the list
 * (taken down, blocked, or on another page) stands on its own.
 */
export function threaded(posts: ReadPostItem[]) {
  const byId = new Map(posts.map((p) => [p.id, p]));
  const rootOf = (p: ReadPostItem): ReadPostItem => {
    const parent = p.parentPostId ? byId.get(p.parentPostId) : undefined;
    return parent ? rootOf(parent) : p;
  };
  const runs = new Map<string, ReadPostItem[]>();
  for (const p of posts) {
    const root = rootOf(p);
    if (root !== p) runs.set(root.id, [...(runs.get(root.id) ?? []), p]);
  }
  return posts
    .filter((p) => rootOf(p) === p)
    .map((post) => ({ post, replies: runs.get(post.id) ?? [] }));
}

/** What the group has done in a chapter: "2 of 4 finished · 3 notes and posts waiting". Empty of one not open yet with nothing in it. */
export const chapterLine = (c: ReadPageChapter, seats: number) =>
  line(
    c.isOpen && `${c.finishedCount} of ${seats} finished`,
    c.waiting > 0 && `${count(c.waiting, "note or post", "notes and posts")} waiting`,
  );

/** How much of a read's talk is still shut to the viewer; null when none of it is. */
export function aheadWords(chapters: ReadPageChapter[]): string | null {
  const n = chapters.reduce((sum, c) => sum + c.waiting, 0);
  if (n === 0) return null;
  return `${count(n, "more note or post is", "more notes and posts are")} ahead of you. ${n === 1 ? "It opens" : "They open"} as you read.`;
}

/**
 * The readers who share their place, by the chapter each has reached (its place in the list), and the same in words for a person who
 * cannot see them. `own` is the viewer's part of it.
 */
export function whereEveryone(people: ReadPerson[], chapters: ReadPageChapter[]) {
  const at = new Map<number, ReadPerson[]>();
  for (const p of people) {
    if (!p.progress || p.progress.stopped) continue;
    const i = Math.min(p.progress.finished, chapters.length - 1);
    at.set(i, [...(at.get(i) ?? []), p]);
  }
  const done = chapters.filter((c) => c.finishedAt).length;
  const own = `You have read ${done} of ${count(chapters.length, "chapter")}.`;
  const others = [...at]
    .flatMap(([i, here]) => here.map((p) => `${personName(p.profile)} on chapter ${i + 1}`))
    .join(", ");
  return { at, own, said: others ? `${own} ${others}.` : own };
}

// People, ratings, and the club's shelf

/** "3 of 12, reading again"; null of a person who keeps their place to themselves. */
export function progressWords({ progress: p }: ReadPerson): string | null {
  if (!p || p.of === 0) return null;
  return `${p.finished} of ${p.of}${p.stopped ? ", stopped reading" : ""}${p.again ? ", reading again" : ""}`;
}

/** What a read or a club may tell the reader about. */
export const BELL: { value: GroupBell; label: string }[] = [
  { value: "all", label: "Everything" },
  { value: "replies", label: "Only replies to me" },
  { value: "off", label: "Nothing" },
];

/** What happens to a person's writing here when they leave, as they choose. */
export const LEAVE_WORDS = {
  ask: "Take down what I wrote here as I go",
  takeDown: "Your posts will show as taken down, and the notes you shared here become yours alone.",
  keep: "Your posts and shared notes stay for the others.",
};

export const starsWords = (half: number) => `${half / 2} of 5`;

/** What stands over a read's ratings, or in their place while they are covered; null when there is nothing to say. */
export function ratingsWords({ open, count: n, shared }: ReadRatings): string | null {
  if (open) {
    if (open.ratings.length === 0) return "Nobody has shared a rating yet.";
    const from = `from ${count(n, "reader")}`;
    return open.averageHalf === null ? from : `Average ${starsWords(open.averageHalf)} ${from}`;
  }
  const others = n - (shared ? 1 : 0);
  if (others <= 0) return null;
  return `${others === 1 ? "1 other reader has" : `${others} other readers have`} shared a rating. They stay covered until you finish the book.`;
}

/** What each thing in the club's coming year is. */
export const COMING_UP: Record<ClubShelf["comingUp"][number]["kind"], string> = {
  meeting: "Meeting",
  start: "First chapter opens",
  end: "Last chapter opens",
};

export const goalWords = (goal: NonNullable<ClubShelf["goal"]>) =>
  `${count(goal.books, "book")} in ${goal.year}. ${goal.finished} finished so far.`;

export const recordWords = ({ books, comments, meetings }: ClubShelf["record"]) =>
  line(
    `${count(books.length, "book")} finished`,
    count(comments, "comment"),
    count(meetings, "meeting"),
  );

/** "4.5 of 5 from 3 members": a book among the club's best. */
export const bestWords = ({ averageHalf, ratings }: ClubRecordBook) =>
  `${starsWords(averageHalf ?? 0)} from ${count(ratings, "member")}`;

/** "3 books · 2 meetings · 1 post": a club's year in numbers. */
export const yearLine = (y: ClubYear) =>
  line(
    count(y.books.length, "book"),
    count(y.meetings, "meeting"),
    count(y.posts, "post"),
    count(y.notes, "shared note"),
    count(y.members, "member"),
  );

/** Under the quote a club liked most: where it is from, who shared it, how many liked it. */
export const likedLine = (q: Extract<ClubYear["bestQuote"], { hidden: false }>) =>
  line(`${q.bookTitle}, ${q.chapterTitle}`, `shared by ${q.by}`, count(q.likes, "like"));

/** Under a read's own copy of its book, while some of its notes are still closed to the reader. */
export const closedChapters = (n: number) =>
  `${count(n, "chapter")} still closed to you. Their notes join this copy as you finish them.`;

/** Under "Read together" on a book's page: who else is at it this week, and what pressing it does. */
export function togetherWords({ started, read }: ReadTogether): string {
  const who =
    started === 0
      ? "Readers are going through this book together this week."
      : `${started === 1 ? "1 other reader" : `${started} other readers`} started this book this week.`;
  return `${who} ${read ? "You get a seat beside them, at your own speed." : "Open a read they can join, at your own speed. You lead it."}`;
}

/** "Edith and 2 others you follow are in it". */
export function friendsLine({ friends }: WithFriends): string {
  const [first, ...rest] = friends;
  return rest.length === 0
    ? `${personName(first ?? null)}, who you follow, is in it`
    : `${personName(first ?? null)} and ${count(rest.length, "other")} you follow are in it`;
}
