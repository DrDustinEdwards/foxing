import type * as W from "@foxing/types";
import { Avatar } from "@/components/ui/avatar";
import { useColors } from "@/constants/colors";
import { Pressable, Text, View } from "react-native";
import { Fonts } from "@/constants/fonts";
import { relativeTime } from "@/lib/relative-time";
import { Byline, SpoilerGate } from "@/components/ui/spoiler-gate";
import { ChatCircleDots, Heart } from "phosphor-react-native";
import { ReportButton } from "@/components/safety/report-button";

export function PostCard({
  post,
  nested,
  revealed,
  canReply,
  onToggleReveal,
  onReply,
  onOpenAuthor,
  onLongPress,
  onBlocked,
  onLike,
}: {
  post: W.ReadPostItem;
  nested?: boolean;
  revealed: boolean;
  canReply: boolean;
  onToggleReveal: () => void;
  onReply?: () => void;
  onOpenAuthor: (username: string) => void;
  onLongPress?: () => void;
  onBlocked?: () => void;
  /** Set where the reader may like the post: a seat, on a post that is not their own. */
  onLike?: () => void;
}) {
  const colors = useColors();
  const name = post.author?.displayName ?? post.author?.username ?? "Reader";
  const hidden = post.hasSpoiler && !revealed;

  return (
    <Pressable
      accessibilityRole="button"
      onLongPress={onLongPress}
      delayLongPress={400}
      accessibilityActions={
        onLongPress ? [{ name: "post-actions", label: "Post actions" }] : undefined
      }
      onAccessibilityAction={onLongPress}
      className="flex-row p-3 mb-2 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
      style={{ opacity: nested ? 0.98 : 1 }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open author profile"
        onPress={() => post.author && onOpenAuthor(post.author.username)}
        hitSlop={4}
      >
        <Avatar profile={post.author} size={nested ? 32 : 36} style={{ marginRight: 10 }} />
      </Pressable>
      <View style={{ flex: 1 }}>
        <Byline
          name={name}
          meta={`${post.isPinned ? "Pinned · " : ""}${relativeTime(post.createdAt)}`}
          onPressName={() => post.author && onOpenAuthor(post.author.username)}
          action={
            <ReportButton
              person={post.author}
              targetType="club_post"
              targetId={post.id}
              onBlocked={onBlocked}
            />
          }
        />

        <SpoilerGate
          hidden={hidden}
          gated={post.hasSpoiler}
          body={post.content}
          hiddenLabel="Spoiler, tap to reveal"
          shownLabel="Spoiler shown, tap to hide"
          onToggle={onToggleReveal}
        />

        <View className="flex-row items-center mt-3 gap-1 flex-wrap">
          {onLike || post.likeCount > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: post.likedByMe, disabled: !onLike }}
              accessibilityLabel={`Like, ${post.likeCount}`}
              disabled={!onLike}
              onPress={onLike}
              hitSlop={8}
              className="flex-row items-center gap-1 px-2 py-1 rounded-full border"
              style={{ borderColor: post.likedByMe ? colors.borderBrand : colors.borderSubtle }}
            >
              <Heart
                color={post.likedByMe ? colors.brandText : colors.textTertiary}
                size={12}
                weight={post.likedByMe ? "fill" : "regular"}
              />
              {post.likeCount > 0 ? (
                <Text
                  style={{ fontFamily: Fonts.uiMedium, fontSize: 11, color: colors.textTertiary }}
                >
                  {post.likeCount}
                </Text>
              ) : null}
            </Pressable>
          ) : null}
          {onReply && canReply && !nested ? (
            <Pressable
              accessibilityRole="button"
              onPress={onReply}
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
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}
