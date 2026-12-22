// The room page's body: the rules and the way in, then the call. The video SDK is in video-call.client.tsx and is fetched only when
// someone presses the button, so no other page's scripts carry it and the server never loads it.
import {
  roomReportTarget,
  useCloseRoom,
  useJoinRoom,
  useRemoveFromRoom,
} from "@foxing/client/video-rooms";
import type { RoomJoin, RoomStatus } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { lazy, Suspense, useState } from "react";
import { SafetyActions } from "~/components/social/safety-actions";
import { FormError } from "~/components/ui";
import { mayEnter, ROOM_KIND_LABEL, roomLine, useLiveRoomStatus } from "./room-card";

const VideoCall = lazy(() => import("./video-call.client"));

const QUIET =
  "A quiet hour: say your goal at the start, keep your microphone off while everyone works, and say how it went at the end.";

export function VideoRoom({
  seed,
  viewerId,
  home,
}: {
  seed: RoomStatus;
  viewerId: string;
  home: string;
}) {
  const status = useLiveRoomStatus(seed.meetingId, seed) ?? seed;
  const join = useJoinRoom();
  const close = useCloseRoom();
  const remove = useRemoveFromRoom();
  const [call, setCall] = useState<RoomJoin | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const at = { meetingId: status.meetingId };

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
          {status.kind === "meeting" ? "" : `. ${QUIET}`}
        </p>
      </div>

      {call && !over ? (
        <Suspense fallback={<p role="status">Loading the room.</p>}>
          <VideoCall
            call={call}
            onOver={setOver}
            onEnd={call.host ? () => void close.run(at) : undefined}
            onRemove={call.host ? (userId) => remove.fire({ ...at, userId }) : undefined}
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
          <FormError error={remove.error ?? close.error} />
        </Suspense>
      ) : (
        <div className="cap-stack" data-gap="3">
          <p role="status">{over ?? roomLine(status)}</p>
          <ul className="cap-text" data-size="small" data-face="ui">
            <li>Your camera and microphone start off. You turn them on.</li>
            <li>
              The host lets each person in from a waiting room, and can mute or remove anyone.
            </li>
            <li>Nothing is recorded, and nobody can share a screen.</li>
            <li>Everyone here is 18 or older and has been a member for at least a day.</li>
          </ul>
          {mayEnter(status) && !over ? (
            <p>
              <button
                type="button"
                className="cap-btn"
                data-variant="primary"
                disabled={join.pending}
                onClick={() => void join.run(at).then((made) => made && setCall(made))}
              >
                {status.state === "open" ? "Join the call" : "Open the room"}
              </button>
            </p>
          ) : null}
          <FormError error={join.error} />
        </div>
      )}
    </div>
  );
}
