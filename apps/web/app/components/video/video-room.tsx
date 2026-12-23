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
import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { lazy, Suspense, useState } from "react";
import { AdultStep } from "~/components/adult-step";
import { SafetyActions } from "~/components/social/safety-actions";
import { FormError } from "~/components/ui";
import { must } from "~/lib/read-form";
import "~/styles/clubs.css";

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
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [fault, setFault] = useState<string | null>(null);
  // Someone to remove, or "all": the call to end for everyone. Neither can be taken back.
  const ending = useConfirmAction<{ id: string; name: string } | "all">();
  const { host } = door;

  return (
    <div className="cap-stack" data-gap="5">
      <div className="cap-stack" data-gap="2">
        <p>
          <Link to={home} className="fx-ui-accent">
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
            hidden={hidden}
            onFault={setFault}
            onEnd={host ? () => ending.ask("all") : undefined}
            onRemove={host ? ending.ask : undefined}
            actions={(person) =>
              person.id === viewerId ? null : (
                <SafetyActions
                  person={{ id: person.id, username: null, displayName: person.name }}
                  targetType="video_call"
                  targetId={roomReportTarget(status.meetingId, person.id)}
                  onBlocked={() => setHidden((was) => new Set(was).add(person.id))}
                />
              )
            }
          />
          <FormError error={fault} />
          <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
          {host ? (
            <ConfirmDialog
              open={ending.subject !== null}
              title={
                ending.subject === "all"
                  ? "End the call for everyone?"
                  : `Remove ${ending.subject?.name ?? ""} from the call?`
              }
              body={[
                ending.subject === "all"
                  ? "Everyone leaves the room, and it does not open again."
                  : "They leave at once and cannot come back in.",
              ]}
              action={ending.subject === "all" ? "End the call" : "Remove"}
              perform={async () => {
                const who = ending.subject;
                if (who) must(await (who === "all" ? host.end() : host.remove(who.id)));
              }}
              {...ending.props}
            />
          ) : null}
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
