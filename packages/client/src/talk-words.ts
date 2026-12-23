// What a read's and a book club's page says of its meetings, polls, posts and people, in words for the website and the phone. Each app
// draws it its own way. Its own entry, outside the barrel.
import type {
  ClubShelf,
  MeetingPerson,
  PollOption,
  ReadMeeting,
  ReadPerson,
  ReadPoll,
  ReadPostItem,
  ReadRatings,
  RsvpAnswer,
  WithFriends,
} from "@foxing/types";
import { personName } from "./read-words";

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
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

/** The answers a person can give, as buttons: which is theirs, and "going" to a full meeting named for what it does. */
export function meetingAnswers(m: ReadMeeting) {
  const full = m.rsvpLimit !== null && m.rsvps.going >= m.rsvpLimit;
  const mine = m.myRsvp === "waitlisted" ? "going" : m.myRsvp;
  return ANSWERS.map(([status, label]) => ({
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

/**
 * The meetings ahead, then the past ones, newest first. A meeting is over at its end, or two hours in when it has none; one called
 * off stays in view until its time has passed, so nobody turns up.
 */
export function splitMeetings(meetings: ReadMeeting[], now: number) {
  const over = (m: ReadMeeting) => (m.endDate ?? m.meetingDate + 7_200_000) < now;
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
export const pressed = (ballot: string[], id: string, most: number) =>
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

// People, ratings, and the club's shelf

/** "3 of 12, reading again"; null of a person who keeps their place to themselves. */
export function progressWords({ progress: p }: ReadPerson): string | null {
  if (!p || p.of === 0) return null;
  return `${p.finished} of ${p.of}${p.stopped ? ", stopped reading" : ""}${p.again ? ", reading again" : ""}`;
}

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

/** "Edith and 2 others you follow are in it". */
export function friendsLine({ friends }: WithFriends): string {
  const [first, ...rest] = friends;
  return rest.length === 0
    ? `${personName(first ?? null)}, who you follow, is in it`
    : `${personName(first ?? null)} and ${count(rest.length, "other")} you follow are in it`;
}
