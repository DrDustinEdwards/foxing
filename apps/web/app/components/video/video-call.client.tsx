// The call itself, on Cloudflare RealtimeKit's core SDK with Foxing's own screen. Client only (.client: the server build leaves it
// out) and loaded lazily by video-room.tsx. The token came from the server after its checks; what a person may do in the call
// (no screen share, no recording, the host's waiting room) is set by their preset there, so nothing here can widen it.
// It imports the SDK and React and nothing else of Foxing's: what it shares with other pages would be moved into the scripts every
// page loads. Report and Remove come in from video-room.tsx.
import {
  RealtimeKitProvider,
  type RTKParticipant,
  useRealtimeKitClient,
  useRealtimeKitMeeting,
  useRealtimeKitSelector,
} from "@cloudflare/realtimekit-react";
import type { RoomJoin } from "@foxing/types";
import { type ReactNode, useEffect, useRef, useState } from "react";

type Props = {
  call: RoomJoin;
  /** Report and Block for one other person in the call, by their Foxing user id. */
  actions: (person: { id: string; name: string }) => ReactNode;
  /** The host's Remove, by Foxing user id. */
  onRemove?: (userId: string) => void;
  /** The call is over for this person; the sentence says why. */
  onOver: (why: string) => void;
  /** The host's "End the call for everyone". */
  onEnd?: () => void;
};

const OVER: Record<string, string> = {
  kicked: "The host removed you from this call.",
  rejected: "The host did not let you in.",
  ended: "This call has ended.",
  left: "You left the call.",
  failed: "The call could not connect. Check your connection and try again.",
};

export default function VideoCall(props: Props) {
  const [meeting, initMeeting] = useRealtimeKitClient();
  const started = useRef(false);
  const { call, onOver } = props;

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Everyone comes in with the microphone and the camera off.
    void initMeeting({ authToken: call.token, defaults: { audio: false, video: false } })
      .then((made) => made?.join())
      .catch(() => onOver(OVER.failed));
  }, [initMeeting, call.token, onOver]);

  // Leaving the page leaves the call.
  useEffect(() => () => leave(meeting), [meeting]);

  return (
    <RealtimeKitProvider value={meeting} fallback={<p role="status">Connecting.</p>}>
      <Call {...props} />
    </RealtimeKitProvider>
  );
}

function Call({ call, actions, onRemove, onOver, onEnd }: Props) {
  const { meeting } = useRealtimeKitMeeting();
  const state = useRealtimeKitSelector((m) => m.self.roomState);
  const others = useRealtimeKitSelector((m) => m.participants.joined.toArray());
  const waiting = useRealtimeKitSelector((m) => m.participants.waitlisted.toArray());
  const micOn = useRealtimeKitSelector((m) => m.self.audioEnabled);
  const camOn = useRealtimeKitSelector((m) => m.self.videoEnabled);
  const left = useTimeLeft(call.endsAt);

  useEffect(() => {
    if (OVER[state]) onOver(OVER[state]);
  }, [state, onOver]);

  // The room's time is up: this browser leaves by itself, and the server shuts the room for anyone who does not.
  useEffect(() => {
    if (left > 0) return;
    leave(meeting);
    onOver(OVER.ended);
  }, [left, meeting, onOver]);

  if (state === "init") return <p role="status">Connecting.</p>;
  if (state === "waitlisted")
    return <p role="status">You are in the waiting room. The host will let you in.</p>;
  if (state === "disconnected") return <p role="status">Connection lost. Reconnecting.</p>;

  return (
    <div className="cap-stack" data-gap="4">
      <p className="cap-text" data-size="small" data-face="ui" role="timer">
        {Math.ceil(left / 60_000)} minutes left. {others.length + 1} here.
      </p>

      {call.host && waiting.length > 0 ? (
        <section className="cap-stack" data-gap="2" aria-label="Waiting room">
          <h2 className="cap-text" data-face="ui">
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
                  onClick={() => meeting.participants.acceptWaitingRoomRequest(p.id)}
                >
                  Let in
                </button>
                <button
                  type="button"
                  className="cap-btn"
                  data-size="sm"
                  onClick={() => void meeting.participants.rejectWaitingRoomRequest(p.id)}
                >
                  Turn away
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
        {others.map((p) => (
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
                    onClick={() => void p.disableAudio()}
                  >
                    Mute
                  </button>
                  {onRemove && p.customParticipantId ? (
                    <button
                      type="button"
                      className="cap-btn"
                      data-size="sm"
                      data-variant="quiet"
                      onClick={() => onRemove(p.customParticipantId as string)}
                    >
                      Remove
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
          aria-pressed={micOn}
          onClick={() => void (micOn ? meeting.self.disableAudio() : meeting.self.enableAudio())}
        >
          {micOn ? "Mute microphone" : "Turn microphone on"}
        </button>
        <button
          type="button"
          className="cap-btn"
          aria-pressed={camOn}
          onClick={() => void (camOn ? meeting.self.disableVideo() : meeting.self.enableVideo())}
        >
          {camOn ? "Turn camera off" : "Turn camera on"}
        </button>
        {call.host ? (
          <button
            type="button"
            className="cap-btn"
            onClick={() => void meeting.participants.disableAllAudio(true)}
          >
            Mute everyone
          </button>
        ) : null}
        <button type="button" className="cap-btn" onClick={() => leave(meeting)}>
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

/** Leaving twice (the button, then the page going away) is not an error to show anyone. */
function leave(meeting: { leave(): Promise<void> } | undefined) {
  meeting?.leave().catch(() => {});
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
  // oxlint-disable-next-line jsx-a11y/media-has-caption -- a live voice: there is nothing to caption ahead of time
  return <audio ref={ref} autoPlay />;
}

/** Milliseconds until the room's time is up, counted down every 15 seconds. */
function useTimeLeft(endsAt: number) {
  const [left, setLeft] = useState(() => endsAt - Date.now());
  useEffect(() => {
    const timer = setInterval(() => setLeft(endsAt - Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [endsAt]);
  return left;
}
