// A meeting's video room: what the server says of it for this person, and the three things done to it. Its own entry
// (@foxing/client/video-rooms), not the barrel. A report from inside a call is `useReport` with targetType "video_call" and
// targetId `roomReportTarget(meetingId, userId)`.
import type * as W from "@foxing/types";
import { useState } from "react";
import { path } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useClockedQuery, useWrite } from "./query";
import { mayReturn, ROOM_OVER, type RoomOver } from "./video-call";

const room = (meetingId: string) => [...keys.reads, "room", meetingId] as const;

/** The id a report about one person in a call carries. */
export const roomReportTarget = (meetingId: string, userId: string) => `${meetingId}:${userId}`;

const AGAIN_MS = 15_000;

/**
 * What the server says of the room for this person, asked again while it can still change, so "the host has opened the room" arrives by
 * itself: every 15 seconds once it is time, and before that at the time it opens (within the hour, for a screen left up). `live` is
 * false while the person is in the call.
 */
export function useRoomStatus<S extends W.RoomStatus | undefined = undefined>(
  meetingId: string,
  seed?: S,
  live = true,
) {
  const api = useApi();
  return useClockedQuery(
    {
      queryKey: room(meetingId),
      queryFn: () => api.get<W.RoomStatus>(path`/meetings/${meetingId}/room`),
    },
    ({ state: { data } }) => {
      if (!live || !data || data.state === "ended") return false;
      // A full room may free a place, and a leader without Plus comes in once another host opens it. Any other refusal is about
      // the person or the club, and stands.
      if (data.refusal && !["conflict", "plus_required"].includes(data.refusal.code)) return false;
      if (data.state !== "early") return AGAIN_MS;
      return Math.min(Math.max(data.opensAt - Date.now(), AGAIN_MS), 3_600_000);
    },
    seed,
  );
}

/** Asks to come in; the host's call opens the room. The token it answers is for this browser's video SDK and nothing else. */
function useJoinRoom() {
  const api = useApi();
  return useWrite<{ meetingId: string }, W.RoomJoin>({
    write: ({ meetingId }) => api.post(path`/meetings/${meetingId}/room/join`),
    invalidates: ({ meetingId }) => [room(meetingId)],
  });
}

/** The host ends the call for everyone. */
function useCloseRoom() {
  const api = useApi();
  return useWrite<{ meetingId: string }>({
    write: ({ meetingId }) => api.post(path`/meetings/${meetingId}/room/close`),
    invalidates: ({ meetingId }) => [room(meetingId)],
  });
}

/** The host puts one person out of this call; they are not let back in. */
function useRemoveFromRoom() {
  const api = useApi();
  return useWrite<{ meetingId: string; userId: string }>({
    write: ({ meetingId, userId }) =>
      api.post(path`/meetings/${meetingId}/room/remove`, { userId }),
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
  "Everyone here has confirmed they are 18 or older. Members can join after a day in the club.",
];

/** "at 5:45 PM", or for another day "on Tuesday, January 5 at 5:45 PM". */
function opening(ms: number) {
  const at = new Date(ms);
  const time = `at ${at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
  if (at.toDateString() === new Date().toDateString()) return time;
  return `on ${at.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })} ${time}`;
}

/** One sentence on where the room is for this reader. */
export function roomLine(status: W.RoomStatus): string {
  if (status.refusal) return status.refusal.message;
  if (status.state === "ended") return ROOM_OVER.ended;
  if (status.state === "early") return `The room opens ${opening(status.opensAt)}.`;
  if (status.state === "open") return "The room is open.";
  return status.isHost
    ? "The room is ready for you to open."
    : "The host has not opened the room yet.";
}

/** Whether the way in is offered: the host once it is time, anyone else once the host has opened it. */
export const mayEnter = (status: W.RoomStatus) =>
  !status.refusal &&
  (status.state === "open" || (status.state === "waiting_for_host" && status.isHost));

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
          end: () => close.run(at),
          remove: (userId: string) => remove.run({ ...at, userId }),
          error: remove.error ?? close.error,
        }
      : null,
  };
}
