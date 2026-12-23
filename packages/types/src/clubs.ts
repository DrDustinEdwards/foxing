import type { MeetingMoney } from "./services";

export type ClubRole = "owner" | "moderator" | "member";

export type RsvpStatus = "going" | "maybe" | "not_going";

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
  /** The read the winning book started in the club. */
  started: { slug: string | null; title: string } | null;
}

/** One choice: plain words, a book of Foxing's (`book` is filled in by the server) or a date for a meeting. */
export interface PollOption {
  id: string;
  label: string;
  bookId?: string;
  book?: { slug: string; author: string; coverUrl: string | null };
  startsAt?: number;
}

export interface PollOutcome {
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
  locationUrl: string | null;
  isCancelled: boolean;
  rsvps: Record<RsvpStatus, number>;
  myRsvp: RsvpStatus | null;
  /** Null for a free meeting. */
  money: MeetingMoney | null;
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
