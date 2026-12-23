// A meeting's video room. The server decides who comes in; a screen shows what it says.
import type { MeetingKind } from "./clubs";

/**
 * Where the room is for this person. `early`: more than 15 minutes before the meeting. `waiting_for_host`: in time, and the host has
 * not opened it. `open`: the host has opened it. `ended`: its time is up, or the host closed it.
 */
export type RoomState = "early" | "waiting_for_host" | "open" | "ended";

/** Why the server will not let this person in, as a code a screen can act on; the sentence comes with it. */
export type RoomRefusalCode =
  | "plus_required" // the host has no Foxing Plus
  | "adult_required" // has not confirmed being 18 or older
  | "forbidden" // a public club, a member of less than a day, removed from this call or from video
  | "conflict" // the meeting was called off, the room is full, or the club has used its rooms for the month
  | "video_not_set_up";

export interface RoomStatus {
  meetingId: string;
  readId: string;
  title: string;
  kind: MeetingKind;
  state: RoomState;
  /** When the host may open it: 15 minutes before the meeting. */
  opensAt: number;
  /** When everyone is put out: the meeting's end, and never more than two hours after its start. */
  endsAt: number;
  /** The person who made the meeting, while they still lead: only they open the room, let people in and close it. */
  isHost: boolean;
  /** Why this person may not come in: a full room, and for the host a used-up month or no Plus, are said here too. */
  refusal: {
    code: Exclude<RoomRefusalCode, "video_not_set_up">;
    message: string;
  } | null;
}

/** What `POST /meetings/:id/room/join` answers: the one token the browser's video SDK joins with. */
export interface RoomJoin {
  token: string;
  host: boolean;
  kind: MeetingKind;
  endsAt: number;
}
