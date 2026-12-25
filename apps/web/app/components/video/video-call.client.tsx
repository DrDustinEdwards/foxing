// The call itself, on Cloudflare RealtimeKit's core SDK with Foxing's own screen. Client only (.client: the server build leaves it
// out) and loaded lazily by video-room.tsx. The token came from the server after its checks; what a person may do in the call
// (no screen share, no recording, the host's waiting room) is set by their preset there, so nothing here can widen it.
// Of Foxing's it imports only @foxing/client/video-call, which only a page that shows a room loads: what it shared with every
// page would be moved into the scripts every page loads. Report and Remove come in from video-room.tsx.
import {
  RealtimeKitProvider,
  type RTKParticipant,
  useRealtimeKitClient,
  useRealtimeKitMeeting,
  useRealtimeKitSelector,
} from "@cloudflare/realtimekit-react";
import { leaveCall, type RoomOver, useCallState, useStartCall } from "@foxing/client/video-call";
import type { RoomJoin } from "@foxing/types";
import { type ReactNode, useEffect, useRef } from "react";

type Props = {
  call: RoomJoin;
  /** Report and Block for one other person in the call, by their Foxing user id. */
  actions: (person: { id: string; name: string }) => ReactNode;
  /** People this person blocked, by Foxing user id: not seen or heard here. */
  hidden: ReadonlySet<string>;
  /** The host's Remove. */
  onRemove?: (person: { id: string; name: string }) => void;
  /** What went wrong with the camera, the microphone or a host's act; null once one works. */
  onFault: (words: string | null) => void;
  /** The call is over for this person, and why. */
  onOver: (why: RoomOver) => void;
  /** The host's "End the call for everyone". */
  onEnd?: () => void;
};

export default function VideoCall(props: Props) {
  const meeting = useStartCall(useRealtimeKitClient(), props.call.token, props.onOver);
  return (
    <RealtimeKitProvider value={meeting} fallback={<p role="status">Connecting.</p>}>
      <Call {...props} />
    </RealtimeKitProvider>
  );
}

function Call({ call, actions, hidden, onRemove, onFault, onOver, onEnd }: Props) {
  const { meeting } = useRealtimeKitMeeting();
  const { wait, others, waiting, micOn, camOn, clock } = useCallState(
    useRealtimeKitSelector,
    meeting,
    call.endsAt,
    onOver,
  );
  const shown = others.filter((p) => !hidden.has(p.customParticipantId ?? ""));
  const run = (act: () => unknown, failed: string) => () =>
    void Promise.resolve()
      .then(act)
      .then(
        () => onFault(null),
        () => onFault(failed),
      );
  if (wait) return <p role="status">{wait}</p>;

  return (
    <div className="cap-stack" data-gap="4">
      <p className="cap-text" data-size="small" data-face="ui" role="timer">
        {clock}
      </p>

      {/* Told to the host as each person arrives; the list below is the same people, with the buttons. */}
      {call.host ? (
        <p className="cap-sr-only" role="status">
          {waiting.length > 0
            ? `Waiting to come in: ${waiting.map((p) => p.name).join(", ")}.`
            : null}
        </p>
      ) : null}
      {call.host && waiting.length > 0 ? (
        <section className="cap-stack" data-gap="2" aria-labelledby="waiting-room">
          <h2 id="waiting-room" className="cap-text" data-face="ui">
            Waiting to come in
          </h2>
          <ul className="cap-stack" data-gap="2">
            {waiting.map((p) => (
              <li key={p.id} className="cap-cluster" data-gap="3">
                <span>{p.name}</span>
                <button
                  type="button"
                  className="cap-btn"
                  data-size="sm"
                  data-variant="primary"
                  onClick={run(
                    () => meeting.participants.acceptWaitingRoomRequest(p.id),
                    `${p.name} was not let in. Try again.`,
                  )}
                >
                  Let in<span className="cap-sr-only"> {p.name}</span>
                </button>
                <button
                  type="button"
                  className="cap-btn"
                  data-size="sm"
                  onClick={run(
                    () => meeting.participants.rejectWaitingRoomRequest(p.id),
                    `${p.name} was not turned away. Try again.`,
                  )}
                >
                  Turn away<span className="cap-sr-only"> {p.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <ul className="fx-room-grid">
        <li className="fx-room-tile">
          <Tile person={meeting.self} on={camOn} mirrored />
          <p className="fx-room-name">You{micOn ? "" : " (muted)"}</p>
        </li>
        {shown.map((p) => (
          <li key={p.id} className="fx-room-tile">
            <Tile person={p} on={p.videoEnabled} />
            <Voice person={p} />
            <p className="fx-room-name">
              {p.name}
              {p.audioEnabled ? "" : " (muted)"}
            </p>
            <div className="cap-cluster" data-gap="2">
              {call.host ? (
                <>
                  <button
                    type="button"
                    className="cap-btn"
                    data-size="sm"
                    data-variant="quiet"
                    onClick={run(() => p.disableAudio(), `${p.name} was not muted. Try again.`)}
                  >
                    Mute<span className="cap-sr-only"> {p.name}</span>
                  </button>
                  {onRemove && p.customParticipantId ? (
                    <button
                      type="button"
                      className="cap-btn"
                      data-size="sm"
                      data-variant="quiet"
                      onClick={() =>
                        onRemove({ id: p.customParticipantId as string, name: p.name })
                      }
                    >
                      Remove<span className="cap-sr-only"> {p.name}</span>
                    </button>
                  ) : null}
                </>
              ) : null}
              {p.customParticipantId ? actions({ id: p.customParticipantId, name: p.name }) : null}
            </div>
          </li>
        ))}
      </ul>

      <div className="cap-cluster" data-gap="3">
        <button
          type="button"
          className="cap-btn"
          onClick={run(
            () => (micOn ? meeting.self.disableAudio() : meeting.self.enableAudio()),
            "The microphone did not change. Check that your browser lets Foxing use it.",
          )}
        >
          {micOn ? "Mute microphone" : "Turn microphone on"}
        </button>
        <button
          type="button"
          className="cap-btn"
          onClick={run(
            () => (camOn ? meeting.self.disableVideo() : meeting.self.enableVideo()),
            "The camera did not change. Check that your browser lets Foxing use it.",
          )}
        >
          {camOn ? "Turn camera off" : "Turn camera on"}
        </button>
        {call.host ? (
          <button
            type="button"
            className="cap-btn"
            onClick={run(
              () => meeting.participants.disableAllAudio(true),
              "Not everyone was muted. Try again.",
            )}
          >
            Mute everyone
          </button>
        ) : null}
        <button type="button" className="cap-btn" onClick={() => leaveCall(meeting)}>
          Leave
        </button>
        {onEnd ? (
          <button type="button" className="cap-btn" data-variant="danger" onClick={onEnd}>
            End the call for everyone
          </button>
        ) : null}
      </div>
    </div>
  );
}

type Seen = Pick<RTKParticipant, "registerVideoElement" | "deregisterVideoElement">;

/** One person's camera. The SDK feeds the element; with the camera off the tile is empty. */
function Tile({ person, on, mirrored }: { person: Seen; on: boolean; mirrored?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    person.registerVideoElement(el);
    return () => person.deregisterVideoElement(el);
  }, [person, on]);
  return (
    <video
      ref={ref}
      className="fx-room-video"
      data-off={on ? undefined : ""}
      data-mirrored={mirrored ? "" : undefined}
      autoPlay
      playsInline
      muted
    />
  );
}

/** Another person's microphone. */
function Voice({ person }: { person: RTKParticipant }) {
  const ref = useRef<HTMLAudioElement>(null);
  const { audioEnabled, audioTrack } = person;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = audioEnabled && audioTrack ? new MediaStream([audioTrack]) : null;
  }, [audioEnabled, audioTrack]);
  return <audio ref={ref} autoPlay />;
}
