import { mayEnter, ROOM_KIND_LABEL, roomLine, useLiveRoomStatus } from "@foxing/client/video-rooms";
import { useRouter } from "expo-router";
import { View } from "react-native";
import { Line } from "@/components/reads/lead-ui";
import { Button } from "@/components/ui/button";

/** A meeting held in a Foxing video room: where the room is for this reader, and the way in. */
export function RoomEntry({ meetingId }: { meetingId: string }) {
  const router = useRouter();
  const status = useLiveRoomStatus(meetingId);
  if (!status) return null;
  return (
    <View style={{ gap: 6, marginTop: 8 }}>
      <Line>
        <Line tone="strong">{ROOM_KIND_LABEL[status.kind]}.</Line> {roomLine(status)}
      </Line>
      {mayEnter(status) ? (
        <Button
          label={status.state === "open" ? "Go to the room" : "Open the room"}
          onPress={() => router.push(`/rooms/${meetingId}`)}
        />
      ) : null}
    </View>
  );
}
