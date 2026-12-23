// The call itself, on Cloudflare RealtimeKit's core SDK with Foxing's own screen. The token came from the server after its checks;
// what a person may do in the call (no screen share, no recording, the host's waiting room) is set by their preset there, so nothing
// here can widen it.
import { MediaStream, type MediaStreamTrack, RTCView } from "@cloudflare/react-native-webrtc";
import {
  RealtimeKitProvider,
  useRealtimeKitClient,
  useRealtimeKitMeeting,
  useRealtimeKitSelector,
} from "@cloudflare/realtimekit-react-native";
import { type RoomOver, useCallState, useStartCall } from "@foxing/client/video-call";
import { roomReportTarget } from "@foxing/client/video-rooms";
import type { RoomJoin } from "@foxing/types";
import { useKeepAwake } from "expo-keep-awake";
import { type ReactNode, useEffect, useState } from "react";
import { NativeModules, Platform, View } from "react-native";
import { confirmAct, Heading, Line } from "@/components/ui/form-parts";
import { ReportButton } from "@/components/safety/report-button";
import { Button } from "@/components/ui/button";

type Props = {
  call: RoomJoin;
  meetingId: string;
  /** The call is over for this person, and why. */
  onOver: (why: RoomOver) => void;
  /** The host's Remove, by Foxing user id. */
  onRemove?: (userId: string) => void;
  /** The host's "End the call for everyone". */
  onEnd?: () => void;
};

// Android keeps a call alive behind a notification while the app is not in front.
const KEEP_ALIVE = {
  enabled: true,
  title: "Foxing video room",
  text: "Tap to return to the call.",
};

export function VideoCall(props: Props) {
  const meeting = useStartCall(
    useRealtimeKitClient({ keepAliveService: KEEP_ALIVE }),
    props.call.token,
    props.onOver,
  );
  // Read in the SDK (ReactHooks, 2.1.0): it stops Android's notification when it hears the call end, but stops listening as this screen
  // goes away, before the call is left. So the notification is taken down here.
  useEffect(
    () => () => {
      if (Platform.OS === "android") NativeModules.RTKHelper?.stopMeetingService?.();
    },
    [],
  );

  return (
    <RealtimeKitProvider value={meeting} fallback={<Waiting>Connecting.</Waiting>}>
      <Call {...props} />
    </RealtimeKitProvider>
  );
}

function Call({ call, meetingId, onRemove, onOver, onEnd }: Props) {
  useKeepAwake();
  const { meeting } = useRealtimeKitMeeting();
  const { wait, others, waiting, micOn, camOn, clock } = useCallState(
    useRealtimeKitSelector,
    meeting,
    call.endsAt,
    onOver,
  );
  const ownTrack = useRealtimeKitSelector((m) => m.self.videoTrack);
  const [failed, setFailed] = useState(false);
  if (wait) return <Waiting>{wait}</Waiting>;

  /** Asks the call to do something, and says so when it did not. */
  const ask = (act: () => unknown) => () => {
    setFailed(false);
    void (async () => act())().catch(() => setFailed(true));
  };

  return (
    <View style={{ gap: 14 }}>
      <Line tone="dim">{clock}</Line>
      {failed ? <Line tone="crit">That did not work. Try again.</Line> : null}

      {call.host && waiting.length > 0 ? (
        <View style={{ gap: 8 }} accessibilityLiveRegion="polite">
          <Heading>Waiting to come in</Heading>
          {waiting.map((p) => (
            <View key={p.id} className="flex-row flex-wrap items-center" style={{ gap: 8 }}>
              <Line tone="strong" style={{ flex: 1 }}>
                {p.name}
              </Line>
              <Button
                label="Let in"
                accessibilityLabel={`Let ${p.name} in`}
                onPress={ask(() => meeting.participants.acceptWaitingRoomRequest(p.id))}
              />
              <Button
                quiet
                label="Turn away"
                accessibilityLabel={`Turn ${p.name} away`}
                onPress={ask(() => meeting.participants.rejectWaitingRoomRequest(p.id))}
              />
            </View>
          ))}
        </View>
      ) : null}

      <View className="flex-row flex-wrap" style={{ gap: 8 }}>
        <Tile
          name={`You${micOn ? "" : " (muted)"}`}
          track={camOn ? ownTrack : undefined}
          mirrored
        />
        {others.map((p) => {
          const userId = p.customParticipantId;
          return (
            <Tile
              key={p.id}
              name={`${p.name}${p.audioEnabled ? "" : " (muted)"}`}
              track={p.videoEnabled ? p.videoTrack : undefined}
            >
              {call.host && p.audioEnabled ? (
                <Button
                  quiet
                  label="Mute"
                  accessibilityLabel={`Mute ${p.name}`}
                  onPress={ask(() => p.disableAudio())}
                />
              ) : null}
              {onRemove && userId ? (
                <Button
                  quiet
                  label="Remove"
                  accessibilityLabel={`Remove ${p.name}`}
                  onPress={() =>
                    confirmAct({
                      title: `Remove ${p.name}?`,
                      body: ["They are put out of this call and cannot come back in."],
                      action: "Remove",
                      cancelLabel: "Keep them",
                      destructive: true,
                      perform: () => onRemove(userId),
                    })
                  }
                />
              ) : null}
              {userId ? (
                <ReportButton
                  person={{ id: userId, displayName: p.name }}
                  targetType="video_call"
                  targetId={roomReportTarget(meetingId, userId)}
                />
              ) : null}
            </Tile>
          );
        })}
      </View>

      <View className="flex-row flex-wrap" style={{ gap: 8 }}>
        <Button
          quiet={!micOn}
          label={micOn ? "Mute microphone" : "Turn microphone on"}
          onPress={ask(() => (micOn ? meeting.self.disableAudio() : meeting.self.enableAudio()))}
        />
        <Button
          quiet={!camOn}
          label={camOn ? "Turn camera off" : "Turn camera on"}
          onPress={ask(() => (camOn ? meeting.self.disableVideo() : meeting.self.enableVideo()))}
        />
        {call.host ? (
          <Button
            quiet
            label="Mute everyone"
            onPress={ask(() => meeting.participants.disableAllAudio(true))}
          />
        ) : null}
        <Button quiet label="Leave" onPress={ask(() => meeting.leave())} />
        {onEnd ? (
          <Button
            quiet
            label="End the call for everyone"
            onPress={() =>
              confirmAct({
                title: "End the call for everyone?",
                body: ["The room closes and nobody can come back in."],
                action: "End the call",
                cancelLabel: "Keep going",
                destructive: true,
                perform: onEnd,
              })
            }
          />
        ) : null}
      </View>
    </View>
  );
}

/** Where this person is while they are not in the call, said aloud as it changes. */
function Waiting({ children }: { children: string }) {
  return (
    <View accessibilityLiveRegion="polite">
      <Line>{children}</Line>
    </View>
  );
}

/** One person: their camera when it is on, their name, and what can be done about them. */
function Tile({
  name,
  track,
  mirrored,
  children,
}: {
  name: string;
  /** The SDK's track is the phone's own WebRTC track; its type is written for a browser. */
  track: unknown;
  mirrored?: boolean;
  children?: ReactNode;
}) {
  // Cloudflare's way to show a track on a phone: a stream holding it, drawn by RTCView. The stream is let go with the tile; the
  // track is the SDK's and stays.
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!track) return;
    const stream = new MediaStream(undefined);
    stream.addTrack(track as MediaStreamTrack);
    // oxlint-disable-next-line react/set-state-in-effect -- the stream is made and let go with the track, outside React
    setUrl(stream.toURL());
    return () => {
      setUrl(null);
      stream.release(false);
    };
  }, [track]);
  return (
    <View style={{ width: "48%", gap: 4 }}>
      <View
        className="rounded-xl overflow-hidden bg-bg-sunken-light dark:bg-bg-sunken-dark"
        style={{ aspectRatio: 1 }}
      >
        {url ? (
          <RTCView streamURL={url} mirror={mirrored} objectFit="cover" style={{ flex: 1 }} />
        ) : null}
      </View>
      <Line tone="strong">{name}</Line>
      <View className="flex-row flex-wrap items-center" style={{ gap: 6 }}>
        {children}
      </View>
    </View>
  );
}
