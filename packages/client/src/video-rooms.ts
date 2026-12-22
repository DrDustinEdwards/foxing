// A meeting's video room: what the server says of it for this person, and the three things done to it. Its own entry
// (@foxing/client/video-rooms), not the barrel. A report from inside a call is `useReport` with targetType "video_call" and
// targetId `roomReportTarget(meetingId, userId)`.
import type * as W from "@foxing/types";
import { useSeededQuery } from "capsomer/react/data";
import { useEffect, useState } from "react";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useWrite } from "./query";

const room = (meetingId: string) => [...keys.reads, "room", meetingId] as const;
const path = (meetingId: string) => `/meetings/${encodeURIComponent(meetingId)}/room`;

/** The id a report about one person in a call carries. */
export const roomReportTarget = (meetingId: string, userId: string) => `${meetingId}:${userId}`;

/** What the server says of the room for this person. A screen waiting for the host calls `refetch` on a timer. */
export function useRoomStatus<S extends W.RoomStatus | undefined = undefined>(
  meetingId: string,
  seed?: S,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: room(meetingId),
      queryFn: () => api.get<W.RoomStatus>(path(meetingId)),
    },
    seed,
  );
}

/** Asks to come in; the host's call opens the room. The token it answers is for this browser's video SDK and nothing else. */
export function useJoinRoom() {
  const api = useApi();
  return useWrite<{ meetingId: string }, W.RoomJoin>({
    write: ({ meetingId }) => api.post(`${path(meetingId)}/join`),
    invalidates: ({ meetingId }) => [room(meetingId)],
  });
}

/** The host ends the call for everyone. */
export function useCloseRoom() {
  const api = useApi();
  return useWrite<{ meetingId: string }>({
    write: ({ meetingId }) => api.post(`${path(meetingId)}/close`),
    invalidates: ({ meetingId }) => [room(meetingId)],
  });
}

/** The host puts one person out of this call; they are not let back in. */
export function useRemoveFromRoom() {
  const api = useApi();
  return useWrite<{ meetingId: string; userId: string }>({
    write: ({ meetingId, userId }) => api.post(`${path(meetingId)}/remove`, { userId }),
  });
}

export const ROOM_KIND_LABEL: Record<W.MeetingKind, string> = {
  meeting: "Video meeting",
  reading_hour: "Quiet reading hour",
  writing_hour: "Quiet writing hour",
};

/** Said above a quiet hour's room. */
export const ROOM_QUIET =
  "A quiet hour: say your goal at the start, keep your microphone off while everyone works, and say how it went at the end.";

/** What everyone is told before they come in. */
export const ROOM_RULES = [
  "Your camera and microphone start off. You turn them on.",
  "The host lets each person in from a waiting room, and can mute or remove anyone.",
  "Nothing is recorded, and nobody can share a screen.",
  "Everyone here is 18 or older and has been a member for at least a day.",
];

/** Why a call is over for this person, by the video service's word for it; `failed` is ours. */
export const ROOM_OVER = {
  kicked: "The host removed you from this call.",
  rejected: "The host did not let you in.",
  ended: "This call has ended.",
  left: "You left the call.",
  failed: "The call could not connect. Check your connection and try again.",
};
export type RoomOver = keyof typeof ROOM_OVER;
export const isRoomOver = (state: string): state is RoomOver => state in ROOM_OVER;

const time = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** One sentence on where the room is for this reader. */
export function roomLine(status: W.RoomStatus): string {
  if (status.refusal) return status.refusal.message;
  if (status.state === "ended") return ROOM_OVER.ended;
  if (status.state === "early") return `The room opens at ${time(status.opensAt)}.`;
  if (status.state === "open") return "The room is open.";
  return status.isHost
    ? "The room is ready for you to open."
    : "The host has not opened the room yet.";
}

/** Whether the way in is offered: the host once it is time, anyone else once the host has opened it. */
export const mayEnter = (status: W.RoomStatus) =>
  !status.refusal &&
  (status.state === "open" || (status.state === "waiting_for_host" && status.isHost));

/** The room's status, asked again every 15 seconds while it can still change, so "the host has opened the room" arrives by itself. */
export function useLiveRoomStatus(meetingId: string, seed?: W.RoomStatus) {
  const query = useRoomStatus(meetingId, seed);
  const state = query.data?.state;
  const { refetch } = query;
  useEffect(() => {
    if (state === "ended") return;
    const timer = setInterval(() => void refetch(), 15_000);
    return () => clearInterval(timer);
  }, [state, refetch]);
  return query.data;
}

/** Milliseconds until the room's time is up, counted down every 15 seconds. */
export function useTimeLeft(endsAt: number) {
  const [left, setLeft] = useState(() => endsAt - Date.now());
  useEffect(() => {
    const timer = setInterval(() => setLeft(endsAt - Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [endsAt]);
  return left;
}
