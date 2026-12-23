import type * as W from "@foxing/types";
import { ChatCircleDots } from "phosphor-react-native";
import { ActivityIndicator, Text, View } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { CommentCard } from "./passage-comment-card";

export function PassageCommentList({
  loading,
  comments,
  replies,
  talk,
  revealed,
  onToggleReveal,
  onReply,
}: {
  loading: boolean;
  comments: W.ReadNote[];
  replies: W.ReadNote[];
  /** The chapters whose talk is open to the reader. */
  talk: W.BookNotes["talk"] | undefined;
  revealed: Set<string>;
  onToggleReveal: (id: string) => void;
  onReply: (comment: W.ReadNote) => void;
}) {
  const colors = useColors();

  if (loading) {
    return (
      <View style={{ paddingVertical: 32, alignItems: "center" }}>
        <ActivityIndicator color={colors.brandUi} />
      </View>
    );
  }

  if (comments.length === 0) {
    return (
      <View style={{ paddingVertical: 32, alignItems: "center", paddingHorizontal: 24 }}>
        <ChatCircleDots color={colors.textTertiary} size={28} weight="regular" />
        <Text
          style={{
            fontFamily: Fonts.body,
            fontSize: 13,
            color: colors.textTertiary,
            marginTop: 8,
            textAlign: "center",
          }}
        >
          No comments yet.
        </Text>
      </View>
    );
  }

  return (
    <>
      {comments.map((c) => (
        <CommentCard
          key={c.id}
          comment={c}
          replies={replies.filter((r) => r.parentId === c.id)}
          revealed={revealed.has(c.id)}
          onToggleReveal={() => onToggleReveal(c.id)}
          // An answer is to a read's group; a close friend's note has none.
          onReply={
            c.readId && c.chapterId && talk?.includes(c.chapterId) ? () => onReply(c) : undefined
          }
        />
      ))}
    </>
  );
}
