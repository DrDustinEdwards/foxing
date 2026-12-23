import {
  mayEnter,
  ROOM_KIND_LABEL,
  ROOM_QUIET,
  ROOM_RULES,
  roomLine,
  useRoomDoor,
  useRoomStatus,
} from "@foxing/client/video-rooms";
import { useLocalSearchParams } from "expo-router";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { AdultStep } from "@/components/reads/pay";
import { Heading, Line, Problem } from "@/components/ui/form-parts";
import { BackHeader } from "@/components/ui/back-header";
import { Button } from "@/components/ui/button";
import { ErrorScreen } from "@/components/ui/error-state";
import { Screen } from "@/components/ui/screen";
import { VideoCall } from "@/components/video/video-call";
import { useColors } from "@/constants/colors";

/** A meeting's video room: the rules and the way in, then the call. The server decides who comes in. */
export default function RoomScreen() {
  const colors = useColors();
  const { meetingId } = useLocalSearchParams<{ meetingId: string }>();
  const door = useRoomDoor(meetingId);
  const query = useRoomStatus(meetingId, undefined, !door.call);
  const status = query.data;

  if (query.isPending)
    return (
      <Screen className="items-center justify-center">
        <ActivityIndicator color={colors.brandUi} />
      </Screen>
    );
  if (!status) return <ErrorScreen query={query} notFound="Room not found." />;

  return (
    <Screen>
      <BackHeader title={status.title} />
      <ScrollView contentContainerClassName="px-4 pb-8" contentContainerStyle={{ gap: 12 }}>
        <Line tone="dim">
          {ROOM_KIND_LABEL[status.kind]}
          {status.kind === "meeting" ? "" : `. ${ROOM_QUIET}`}
        </Line>
        {door.call ? (
          <>
            <VideoCall
              call={door.call}
              meetingId={meetingId}
              onOver={door.onOver}
              onEnd={door.host ? () => void door.host?.end() : undefined}
              onRemove={door.host ? (id) => void door.host?.remove(id) : undefined}
            />
            <Problem error={door.host?.error} />
          </>
        ) : (
          <>
            <View accessibilityLiveRegion="polite">
              <Heading>{door.over ?? roomLine(status)}</Heading>
            </View>
            <View style={{ gap: 6 }}>
              {ROOM_RULES.map((rule) => (
                <Line key={rule}>{rule}</Line>
              ))}
            </View>
            {status.refusal?.code === "adult_required" ? <AdultStep words="A video room" /> : null}
            {mayEnter(status) && door.open ? (
              <Button
                label={status.state === "open" ? "Join the call" : "Open the room"}
                disabled={door.entering}
                onPress={door.enter}
              />
            ) : null}
            <Problem error={door.enterError} />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
