import type { MeetingMoney } from "./services";

export type ClubRole = "owner" | "moderator" | "member";

/** `waitlisted` is given, never asked for: "going" to a full meeting. */
export type RsvpStatus = "going" | "maybe" | "not_going" | "waitlisted";
/** What a person can answer. */
export type RsvpAnswer = Exclude<RsvpStatus, "waitlisted">;
export type MeetingRepeat = "weekly" | "biweekly" | "monthly";
export interface MeetingPerson {
  id: string;
  name: string;
  bringing: string | null;
  /** Whether they came; only the people who run the meeting are sent it. */
  attended?: boolean | null;
}

export interface ClubPollItem {
  id: string;
  title: string;
  description: string | null;
  /** `irv` is ranked choice: a ballot orders the options, and the last-placed is struck out round by round. */
  pollType: "single" | "irv";
  /** Set on a pick-several poll: how many options one ballot may choose. */
  maxChoices: number | null;
  options: PollOption[];
  closesAt: number | null;
  /** Closed by a person, or past its closing time. */
  isClosed: boolean;
  createdBy: string;
  /** Counts by option id: first choices, or every choice on a pick-several poll. */
  tallies: Record<string, number>;
  voteCount: number;
  myVote: string[] | null;
  /** Once closed: who won and, for ranked choice, each round. Null while open. */
  result: PollOutcome | null;
  /** The read the winning book started in the club, once it is published. */
  started: { id: string; slug: string | null; title: string } | null;
}

/** One choice: plain words, a book of Foxing's (`book` is filled in by the server) or a date for a meeting. */
export interface PollOption {
  id: string;
  label: string;
  bookId?: string;
  book?: { slug: string; author: string; coverUrl: string | null };
  startsAt?: number;
}

interface PollOutcome {
  /** Null when nobody voted. */
  winnerId: string | null;
  /** The lead was shared; `winnerId` is then the first of them as listed, and nothing starts by itself. */
  isTie: boolean;
  rounds: { counts: Record<string, number>; eliminatedId: string | null; exhausted: number }[];
}

/** What a meeting is: a club's meeting, or a quiet hour of reading or of writing together. */
export type MeetingKind = "meeting" | "reading_hour" | "writing_hour";

export interface ClubMeetingItem {
  id: string;
  title: string;
  description: string | null;
  meetingDate: number;
  endDate: number | null;
  meetingType: string;
  kind: MeetingKind;
  /** Held in a Foxing video room: `useRoomStatus(id)` says whether this person may come in. */
  videoRoom: boolean;
  locationName: string | null;
  locationAddress: string | null;
  locationUrl: string | null;
  isCancelled: boolean;
  /** Raised by each change; a calendar that holds the meeting takes the newer one. */
  revision: number;
  repeat: MeetingRepeat | null;
  rsvpLimit: number | null;
  host: { id: string; name: string } | null;
  /** The chapters it discusses, by title, and the read they are in. */
  discusses: {
    readId: string;
    readTitle: string;
    bookId: string | null;
    /** The viewer leads that read, so may have AI draft the meeting's questions. */
    canDraft: boolean;
    fromChapterId: string;
    toChapterId: string;
    from: string;
    to: string;
  } | null;
  rsvps: Record<RsvpStatus, number>;
  myRsvp: RsvpStatus | null;
  /** Null for a free meeting. */
  money: MeetingMoney | null;
  myBringing: string | null;
  /** Who answered, the longest-standing first. */
  going: MeetingPerson[];
  maybe: MeetingPerson[];
  waiting: MeetingPerson[];
  /** The meeting's own thread, once someone has opened it. */
  threadId: string | null;
  /** The viewer may change it or call it off. */
  canChange: boolean;
}

/** The keepalive frames of a club's live socket. The ClubRoom registers this exact
 *  pair with setWebSocketAutoResponse, so the runtime answers a ping without waking
 *  the object; the match is on the exact string, so both sides import these. */
export const PING_FRAME = JSON.stringify({ t: "ping" });

export const PONG_FRAME = JSON.stringify({ t: "pong" });

/** What an invite code shows before the reader joins. */
export interface InvitePreview {
  club: {
    id: string;
    slug: string | null;
    name: string;
    description: string | null;
    coverUrl: string | null;
    memberApproval: boolean;
  };
  memberCount: number;
}
