// The room page's body: the rules and the way in, then the call. The video SDK is in video-call.client.tsx and is fetched only when
// someone presses the button, so no other page's scripts carry it and the server never loads it.
import {
  mayEnter,
  ROOM_KIND_LABEL,
  ROOM_QUIET,
  ROOM_RULES,
  roomLine,
  roomReportTarget,
  useRoomDoor,
  useRoomStatus,
} from "@foxing/client/video-rooms";
import type { RoomStatus } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { lazy, Suspense } from "react";
import { AdultStep } from "~/components/adult-step";
import { SafetyActions } from "~/components/social/safety-actions";
import { FormError } from "~/components/ui";

const VideoCall = lazy(() => import("./video-call.client"));

export function VideoRoom({
  seed,
  viewerId,
  home,
}: {
  seed: RoomStatus;
  viewerId: string;
  home: string;
}) {
  const door = useRoomDoor(seed.meetingId);
  const status = useRoomStatus(seed.meetingId, seed, !door.call).data;

  return (
    <div className="cap-stack" data-gap="5">
      <div className="cap-stack" data-gap="2">
        <p>
          <Link to={home} className="fx-club-thread-link">
            &larr; Back
          </Link>
        </p>
        <h1 className="fx-club-thread-title">{status.title}</h1>
        <p className="cap-text" data-size="small" data-face="ui">
          {ROOM_KIND_LABEL[status.kind]}
          {status.kind === "meeting" ? "" : `. ${ROOM_QUIET}`}
        </p>
      </div>

      {door.call ? (
        <Suspense fallback={<p role="status">Loading the room.</p>}>
          <VideoCall
            call={door.call}
            onOver={door.onOver}
            onEnd={door.host?.end}
            onRemove={door.host?.remove}
            actions={(person) =>
              person.id === viewerId ? null : (
                <SafetyActions
                  person={{ id: person.id, username: null, displayName: person.name }}
                  targetType="video_call"
                  targetId={roomReportTarget(status.meetingId, person.id)}
                />
              )
            }
          />
          <FormError error={door.host?.error} />
        </Suspense>
      ) : (
        <div className="cap-stack" data-gap="3">
          <p role="status">{door.over ?? roomLine(status)}</p>
          <ul className="cap-text" data-size="small" data-face="ui">
            {ROOM_RULES.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
          {status.refusal?.code === "adult_required" ? <AdultStep /> : null}
          {mayEnter(status) && door.open ? (
            <p>
              <button
                type="button"
                className="cap-btn"
                data-variant="primary"
                disabled={door.entering}
                onClick={door.enter}
              >
                {status.state === "open" ? "Join the call" : "Open the room"}
              </button>
            </p>
          ) : null}
          <FormError error={door.enterError} />
        </div>
      )}
    </div>
  );
}
