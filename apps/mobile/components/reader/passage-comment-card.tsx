import { HELD_WORDS } from "@foxing/client/held-words";
import type * as W from "@foxing/types";
import { Line } from "@/components/reads/lead-ui";
import { ChatCircleDots } from "phosphor-react-native";
import { Pressable, Text, View } from "react-native";
import { ReportButton } from "@/components/safety/report-button";
import { Avatar } from "@/components/ui/avatar";
import { Byline, SpoilerGate } from "@/components/ui/spoiler-gate";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { relativeTime } from "@/lib/relative-time";

export function CommentCard({
  comment,
  replies,
  revealed,
  onToggleReveal,
  onReply,
}: {
  comment: W.ReadNote;
  replies: W.ReadNote[];
  revealed: boolean;
  onToggleReveal: () => void;
  /** Left out where the note takes no answers. */
  onReply?: () => void;
}) {
  const colors = useColors();
  const name = comment.author?.displayName ?? comment.author?.username ?? "Reader";
  const gated = comment.containsSpoilers;
  const hidden = gated && !revealed;

  return (
    <View className="flex-row p-3 mb-2 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark">
      <Avatar
        profile={{ avatarUrl: comment.author?.avatarUrl ?? null, displayName: name, username: "" }}
        size={36}
        style={{ marginRight: 10 }}
      />
      <View style={{ flex: 1 }}>
        <Byline
          name={name}
          meta={relativeTime(comment.createdAt)}
          action={
            <ReportButton person={comment.author} targetType="annotation" targetId={comment.id} />
          }
        />

        <SpoilerGate
          hidden={hidden}
          gated={gated}
          body={comment.body}
          hiddenLabel="Spoiler, tap to reveal"
          shownLabel="Shown, tap to hide"
          onToggle={onToggleReveal}
          accessibilityRole="button"
        />

        {comment.held ? <Line tone="dim">{HELD_WORDS}</Line> : null}
        {onReply ? (
          <View className="flex-row items-center mt-3">
            <Pressable
              onPress={onReply}
              accessibilityRole="button"
              className="flex-row items-center gap-1 px-2 py-1 rounded-full border"
              style={{ borderColor: colors.borderSubtle }}
            >
              <ChatCircleDots color={colors.textTertiary} size={12} />
              <Text
                style={{ fontFamily: Fonts.uiMedium, fontSize: 11, color: colors.textTertiary }}
              >
                Reply
              </Text>
            </Pressable>
          </View>
        ) : null}

        {replies.length > 0 ? (
          <View
            style={{
              marginTop: 10,
              paddingLeft: 12,
              borderLeftWidth: 2,
              borderLeftColor: colors.borderSubtle,
            }}
          >
            {replies.map((r) => (
              <View key={r.id} style={{ marginBottom: 8 }}>
                <View className="flex-row items-center" style={{ marginBottom: 2 }}>
                  <Text
                    style={{
                      fontFamily: Fonts.uiMedium,
                      fontSize: 12,
                      color: colors.textPrimary,
                      marginRight: 6,
                      flexShrink: 1,
                    }}
                    numberOfLines={1}
                  >
                    {r.author?.displayName ?? r.author?.username ?? "Reader"}
                  </Text>
                  <Text
                    style={{
                      flex: 1,
                      fontFamily: Fonts.ui,
                      fontSize: 10,
                      color: colors.textTertiary,
                    }}
                  >
                    {relativeTime(r.createdAt)}
                  </Text>
                  <ReportButton person={r.author} targetType="annotation" targetId={r.id} />
                </View>
                <Text
                  style={{
                    fontFamily: Fonts.body,
                    fontSize: 13,
                    color: colors.textPrimary,
                    lineHeight: 19,
                  }}
                >
                  {r.body}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}
