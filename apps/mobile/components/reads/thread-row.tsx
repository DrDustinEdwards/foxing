import type * as W from "@foxing/types";
import { CaretRight, PushPin } from "phosphor-react-native";
import { Pressable, Text, View } from "react-native";
import { ReportButton } from "@/components/safety/report-button";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { relativeTime } from "@/lib/relative-time";

/** One of a read's general threads, in the read's page. */
export function ThreadRow({ thread: t, onOpen }: { thread: W.ReadThreadItem; onOpen: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onOpen}
      className="flex-row items-center p-3 mb-2 rounded-xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
    >
      <View style={{ flex: 1, paddingRight: 12 }}>
        <View className="flex-row items-center gap-1">
          {t.isPinned ? <PushPin color={colors.textTertiary} size={12} weight="fill" /> : null}
          <Text
            style={{
              fontFamily: Fonts.uiMedium,
              fontSize: 15,
              color: colors.textPrimary,
            }}
            numberOfLines={2}
          >
            {t.title}
          </Text>
        </View>
        <Text
          style={{
            fontFamily: Fonts.mono,
            fontSize: 11,
            color: colors.textTertiary,
            marginTop: 4,
          }}
        >
          {t.author ? `${t.author.displayName ?? t.author.username} · ` : ""}
          {relativeTime(t.createdAt)} · {t.postCount} {t.postCount === 1 ? "post" : "posts"}
          {t.hasSpoilers ? " · Spoilers" : ""}
        </Text>
      </View>
      <ReportButton person={t.author} targetType="club_thread" targetId={t.id} />
      <CaretRight color={colors.textTertiary} size={14} />
    </Pressable>
  );
}
