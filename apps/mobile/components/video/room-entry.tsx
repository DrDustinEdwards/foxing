import { mayEnter, ROOM_KIND_LABEL, roomLine, useRoomStatus } from "@foxing/client/video-rooms";
import { useRouter } from "expo-router";
import { View } from "react-native";
import { AdultStep } from "@/components/reads/pay";
import { Line } from "@/components/ui/form-parts";
import { Button } from "@/components/ui/button";

/** A meeting held in a Foxing video room: where the room is for this reader, and the way in. */
export function RoomEntry({ meetingId }: { meetingId: string }) {
  const router = useRouter();
  const { data: status, isError } = useRoomStatus(meetingId);
  if (!status)
    return isError ? (
      <Line>The video room did not load. Check your connection and open this page again.</Line>
    ) : null;
  return (
    <View style={{ gap: 6, marginTop: 8 }}>
      <Line>
        <Line tone="strong">{ROOM_KIND_LABEL[status.kind]}.</Line> {roomLine(status)}
      </Line>
      {status.refusal?.code === "adult_required" ? <AdultStep words="A video room" /> : null}
      {mayEnter(status) ? (
        <Button
          label={status.state === "open" ? "Go to the room" : "Open the room"}
          onPress={() => router.push(`/rooms/${meetingId}`)}
        />
      ) : null}
    </View>
  );
}
