// A meeting's video room, as a meeting page shows it: where the room is for this reader and the way in. Mount it wherever a meeting
// with `videoRoom` is shown. It carries no video code; the call itself is the page at `roomPath`, opened as a full page load
// (reloadDocument) because only that page's headers allow the camera, the microphone and the video service.
import { useRoomStatus } from "@foxing/client/video-rooms";
import type { MeetingKind, RoomStatus } from "@foxing/types";
import { ButtonLink } from "capsomer/react/link";
import { useEffect } from "react";

const roomPath = (readSlug: string, meetingId: string) =>
  `/reads/${encodeURIComponent(readSlug)}/meetings/${encodeURIComponent(meetingId)}/room`;

export const ROOM_KIND_LABEL: Record<MeetingKind, string> = {
  meeting: "Video meeting",
  reading_hour: "Quiet reading hour",
  writing_hour: "Quiet writing hour",
};

const time = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** One sentence on where the room is for this reader. */
export function roomLine(status: RoomStatus): string {
  if (status.refusal) return status.refusal.message;
  if (status.state === "ended") return "This call has ended.";
  if (status.state === "early") return `The room opens at ${time(status.opensAt)}.`;
  if (status.state === "open") return "The room is open.";
  return status.isHost
    ? "The room is ready for you to open."
    : "The host has not opened the room yet.";
}

/** Whether the way in is offered: the host once it is time, anyone else once the host has opened it. */
export const mayEnter = (status: RoomStatus) =>
  !status.refusal &&
  (status.state === "open" || (status.state === "waiting_for_host" && status.isHost));

/** The room's status, asked again every 15 seconds while it can still change, so "the host has opened the room" arrives by itself. */
export function useLiveRoomStatus(meetingId: string, seed?: RoomStatus) {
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

/**
 * What a meeting page mounts for a meeting with `videoRoom`. `readSlug` may be the read's id.
 * @public The meeting page is the AI thread's and is not on main yet; drop this tag when it mounts the card.
 */
export function RoomCard({ readSlug, meetingId }: { readSlug: string; meetingId: string }) {
  const status = useLiveRoomStatus(meetingId);
  if (!status) return null;
  return (
    <div className="cap-stack" data-gap="2">
      <p className="cap-text" data-size="small" data-face="ui">
        <strong>{ROOM_KIND_LABEL[status.kind]}.</strong>{" "}
        <span role="status">{roomLine(status)}</span>
      </p>
      {mayEnter(status) ? (
        <p>
          <ButtonLink to={roomPath(readSlug, meetingId)} reloadDocument size="sm">
            {status.state === "open" ? "Go to the room" : "Open the room"}
          </ButtonLink>
        </p>
      ) : null}
    </div>
  );
}
