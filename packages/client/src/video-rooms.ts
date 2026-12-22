// A meeting's video room: what the server says of it for this person, and the three things done to it. Its own entry
// (@foxing/client/video-rooms), not the barrel. A report from inside a call is `useReport` with targetType "video_call" and
// targetId `roomReportTarget(meetingId, userId)`.
import type * as W from "@foxing/types";
import { useSeededQuery } from "capsomer/react/data";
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
