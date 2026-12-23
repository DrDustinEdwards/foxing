// A meeting's video room, as a meeting page shows it: where the room is for this reader and the way in. Mount it wherever a meeting
// with `videoRoom` is shown. It carries no video code; the call itself is the page at `roomPath`, opened as a full page load
// (reloadDocument) because only that page's headers allow the camera, the microphone and the video service.
import { mayEnter, ROOM_KIND_LABEL, roomLine, useRoomStatus } from "@foxing/client/video-rooms";
import { AdultStep } from "~/components/adult-step";
import { ButtonLink } from "capsomer/react/link";

const roomPath = (readSlug: string, meetingId: string) =>
  `/reads/${encodeURIComponent(readSlug)}/meetings/${encodeURIComponent(meetingId)}/room`;

/** What a meeting page mounts for a meeting with `videoRoom`. `readSlug` may be the read's or the club's id. */
export function RoomCard({ readSlug, meetingId }: { readSlug: string; meetingId: string }) {
  const status = useRoomStatus(meetingId).data;
  if (!status) return null;
  return (
    <div className="cap-stack" data-gap="2">
      <p className="cap-text" data-size="small" data-face="ui">
        <strong>{ROOM_KIND_LABEL[status.kind]}.</strong>{" "}
        <span role="status">{roomLine(status)}</span>
      </p>
      {status.refusal?.code === "adult_required" ? <AdultStep /> : null}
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
