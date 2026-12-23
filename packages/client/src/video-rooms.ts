// A meeting's video room: what the server says of it for this person, and the three things done to it. Its own entry
// (@foxing/client/video-rooms), not the barrel. A report from inside a call is `useReport` with targetType "video_call" and
// targetId `roomReportTarget(meetingId, userId)`.
import type * as W from "@foxing/types";
import { useSeededQuery } from "capsomer/react/data";
import { useEffect, useState } from "react";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useWrite } from "./query";
import { mayReturn, ROOM_OVER, type RoomOver } from "./video-call";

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

/**
 * The room's status, asked again while it can still change, so "the host has opened the room" arrives by itself: every 15 seconds
 * once it is time, and before that at the time it opens (within the hour, for a screen left up).
 */
export function useLiveRoomStatus(meetingId: string, seed?: W.RoomStatus) {
  const query = useRoomStatus(meetingId, seed);
  const state = query.data?.state;
  const opensAt = query.data?.opensAt ?? 0;
  const { refetch } = query;
  useEffect(() => {
    if (state === "ended") return;
    const every =
      state === "early" ? Math.min(Math.max(opensAt - Date.now(), 15_000), 3_600_000) : 15_000;
    const timer = setInterval(() => void refetch(), every);
    return () => clearInterval(timer);
  }, [state, opensAt, refetch]);
  return query.data;
}

/** The way into a room and what its host does to it, as the room's screen holds them. */
export function useRoomDoor(meetingId: string) {
  const join = useJoinRoom();
  const close = useCloseRoom();
  const remove = useRemoveFromRoom();
  const [call, setCall] = useState<W.RoomJoin | null>(null);
  const [over, setOver] = useState<RoomOver | null>(null);
  const at = { meetingId };
  return {
    /** The server's way in, while this person is in the call. */
    call: over ? null : call,
    /** Why the call is over for this person, once it is. */
    over: over && ROOM_OVER[over],
    onOver: setOver,
    /** Whether the way in is still offered: before the call, and after one this person left or that failed. */
    open: !over || mayReturn(over),
    entering: join.pending,
    enter: () =>
      void join.run(at).then((made) => {
        if (!made) return;
        setCall(made);
        setOver(null);
      }),
    enterError: join.error,
    /** The host's two acts; null for anyone else. */
    host: call?.host
      ? {
          end: () => void close.run(at),
          remove: (userId: string) => remove.fire({ ...at, userId }),
          error: remove.error ?? close.error,
        }
      : null,
  };
}
