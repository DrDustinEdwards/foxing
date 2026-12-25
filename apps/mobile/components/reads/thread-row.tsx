import { HELD_WORDS } from "@foxing/client/held-words";
import { personName, count } from "@foxing/client/read-words";
import type * as W from "@foxing/types";
import { CaretRight, PushPin } from "phosphor-react-native";
import { Pressable, Text, View } from "react-native";
import { Line } from "@/components/ui/form-parts";
import { ReportButton } from "@/components/safety/report-button";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { relativeTime } from "@/lib/relative-time";
import { CARD } from "@/components/ui/card";

/** One of a read's general threads, in the read's page. */
export function ThreadRow({ thread: t, onOpen }: { thread: W.ReadThreadItem; onOpen: () => void }) {
  const colors = useColors();
  return (
    <View className={`${CARD} flex-row items-center p-3 mb-2`}>
      <Pressable accessibilityRole="button" onPress={onOpen} style={{ flex: 1, paddingRight: 12 }}>
        <View className="flex-row items-center gap-1">
          {t.isPinned ? <PushPin color={colors.textSecondary} size={12} weight="fill" /> : null}
          {t.unread ? (
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 12, color: colors.brandText }}>
              New
            </Text>
          ) : null}
          <Text
            style={{
              fontFamily: Fonts.uiMedium,
              fontSize: 15,
              color: colors.textPrimary,
              flexShrink: 1,
            }}
            numberOfLines={2}
          >
            {t.title}
          </Text>
        </View>
        <Text
          style={{
            fontFamily: Fonts.ui,
            fontSize: 12,
            color: colors.textSecondary,
            marginTop: 4,
          }}
        >
          {t.type === "announcement" ? "Announcement · " : ""}
          {t.chapterId ? "" : `${personName(t.author, "Deleted account")} · `}
          {relativeTime(t.createdAt)} · {count(t.postCount, "post")}
          {t.hasSpoilers ? " · Spoilers" : ""}
        </Text>
        {t.held ? <Line tone="dim">{HELD_WORDS}</Line> : null}
      </Pressable>
      <ReportButton person={t.author} targetType="club_thread" targetId={t.id} />
      <CaretRight color={colors.textSecondary} size={14} />
    </View>
  );
}
