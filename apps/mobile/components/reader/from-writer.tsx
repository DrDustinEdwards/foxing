// Over the reader's bottom bar in a release on its writer's page: following the writer, the membership, the finished book, and the
// writers they recommend. The website shows the same at the end of a chapter.
import { useFollow } from "@foxing/client";
import { personName } from "@foxing/client/read-words";
import { useAfterChapter } from "@foxing/client/writers";
import { useRouter } from "expo-router";
import { View } from "react-native";
import { Line, Problem } from "@/components/reads/lead-ui";
import { storeSells, useSeatLink } from "@/lib/store";

const LINK = { paddingVertical: 12 };

export function FromWriter({ bookId }: { bookId: string }) {
  const router = useRouter();
  const after = useAfterChapter(bookId).data;
  const follow = useFollow();
  const seatLink = useSeatLink();
  if (!after) return null;
  const { writer } = after;
  const open = (username: string) => router.push(`/writers/${username}` as never);
  return (
    <View className="flex-row flex-wrap items-center" style={{ columnGap: 16 }}>
      {after.isFollowing ? (
        <Line tone="link" style={LINK} onPress={() => open(writer.username)}>
          {personName(writer)}
        </Line>
      ) : (
        <Line
          tone="link"
          style={LINK}
          onPress={() => void follow.run({ userId: writer.id, on: true })}
        >
          Follow {personName(writer)}
        </Line>
      )}
      {after.hasMembership && !after.isMember && (storeSells || seatLink) ? (
        <Line tone="link" style={LINK} onPress={() => open(writer.username)}>
          Become a member
        </Line>
      ) : null}
      {after.canBuy && seatLink ? (
        <Line tone="link" style={LINK} onPress={() => open(writer.username)}>
          Buy the book
        </Line>
      ) : null}
      {after.recommends.length > 0 ? <Line>Recommends</Line> : null}
      {after.recommends.slice(0, 2).map((r) => (
        <Line key={r.id} tone="link" style={LINK} onPress={() => open(r.username)}>
          {personName(r)}
        </Line>
      ))}
      <Problem error={follow.error} />
    </View>
  );
}
