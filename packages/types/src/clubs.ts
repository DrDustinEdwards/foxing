export type ClubRole = "owner" | "moderator" | "member";

export type RsvpStatus = "going" | "maybe" | "not_going";

export interface ClubPollItem {
  id: string;
  title: string;
  description: string | null;
  pollType: "single" | "irv";
  options: { id: string; label: string; bookId?: string }[];
  closesAt: number | null;
  isClosed: boolean;
  createdBy: string;
  /** First-preference counts by option id. */
  tallies: Record<string, number>;
  voteCount: number;
  myVote: string[] | null;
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
