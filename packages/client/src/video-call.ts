// What a call's screen does with Cloudflare RealtimeKit, the same in the browser and on the phone: each hands in its own SDK's
// hooks. Its own entry (@foxing/client/video-call) and React alone: only a page that shows a room loads it.
import { useEffect, useRef, useState } from "react";

/** Why a call is over for this person, by the video service's word for it. `failed` is also ours, for a call that never started. */
export const ROOM_OVER = {
  kicked: "The host removed you from this call.",
  rejected: "The host did not let you in.",
  ended: "This call has ended.",
  left: "You left the call.",
  failed: "The call could not connect. Check your connection and try again.",
};
export type RoomOver = keyof typeof ROOM_OVER;
export const isRoomOver = (state: string): state is RoomOver => state in ROOM_OVER;
/** Over in a way the person can undo by coming in again. */
export const mayReturn = (why: RoomOver) => why === "failed" || why === "left";

/** What a person sees in place of the call while they are not in it yet, by the video service's word for where they are. */
const WAIT: Record<string, string> = {
  init: "Connecting.",
  waitlisted: "You are in the waiting room. The host will let you in.",
  disconnected: "Connection lost. Reconnecting.",
};

type Leaves = { leave(): Promise<void> };
type Joins = Leaves & { join(): Promise<void> };
type InCall = Leaves & {
  self: { roomState: string; audioEnabled: boolean; videoEnabled: boolean };
  participants: { joined: { toArray(): unknown[] }; waitlisted: { toArray(): unknown[] } };
};
type People<M extends InCall, K extends "joined" | "waitlisted"> = ReturnType<
  M["participants"][K]["toArray"]
>;

/** Leaving twice (the button, then the screen going away) is not an error to show anyone. */
export function leaveCall(meeting: Leaves | undefined) {
  meeting?.leave().catch((err) => console.error("Leaving the call failed", err));
}

/** Starts the call once with the server's token, and leaves it when the screen goes away. Takes what the SDK's client hook gave. */
export function useStartCall<M extends Joins>(
  [meeting, initMeeting]: readonly [
    M | undefined,
    (options: {
      authToken: string;
      defaults: { audio: boolean; video: boolean };
    }) => Promise<M | undefined>,
  ],
  token: string,
  onOver: (why: RoomOver) => void,
) {
  const started = useRef(false);
  // The screen went away while the call was still being made: it is left as soon as it exists, never joined.
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    if (!started.current) {
      started.current = true;
      // Everyone comes in with the microphone and the camera off.
      void initMeeting({ authToken: token, defaults: { audio: false, video: false } })
        .then((made) => (gone.current ? leaveCall(made) : made?.join()))
        .catch((err) => {
          console.error("The call did not start", err);
          onOver("failed");
        });
    }
    return () => {
      gone.current = true;
    };
  }, [initMeeting, token, onOver]);
  useEffect(() => () => leaveCall(meeting), [meeting]);
  return meeting;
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

/**
 * The call as its screen shows it, through the SDK's selector hook. Says when the call is over for this person, and at the room's
 * time leaves by itself (the server shuts the room for anyone who does not).
 */
export function useCallState<M extends InCall>(
  useSelector: <T>(pick: (meeting: M) => T) => T,
  meeting: M,
  endsAt: number,
  onOver: (why: RoomOver) => void,
) {
  const state = useSelector((m) => m.self.roomState);
  const others = useSelector((m) => m.participants.joined.toArray() as People<M, "joined">);
  const waiting = useSelector(
    (m) => m.participants.waitlisted.toArray() as People<M, "waitlisted">,
  );
  const micOn = useSelector((m) => m.self.audioEnabled);
  const camOn = useSelector((m) => m.self.videoEnabled);
  const left = useTimeLeft(endsAt);

  useEffect(() => {
    if (isRoomOver(state)) onOver(state);
  }, [state, onOver]);

  useEffect(() => {
    if (left > 0) return;
    leaveCall(meeting);
    onOver("ended");
  }, [left, meeting, onOver]);

  const minutes = Math.ceil(left / 60_000);
  return {
    /** The sentence shown in place of the call, or null once this person is in it. */
    wait: WAIT[state] ?? null,
    others,
    waiting,
    micOn,
    camOn,
    clock: `${minutes} ${minutes === 1 ? "minute" : "minutes"} left. ${others.length + 1} here.`,
  };
}
