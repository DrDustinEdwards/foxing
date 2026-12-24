import { Screen } from "@/components/ui/screen";
import { View, Text, Pressable, type ViewProps } from "react-native";
import { Moon } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Radius } from "@/constants/shape";
import { FromWriter } from "@/components/reader/from-writer";
import type { useReaderChapter } from "@/components/reader/use-reader-chapter";
import { readingTime } from "@/lib/chapters";
import type { MenuView } from "@/components/reader/menu-sheet";
import { ProgressSlider } from "@/components/reader/progress-slider";
import type { SleepTimerOption } from "@/components/reader/sleep-timer-sheet";
import { formatRemaining } from "@/components/reader/reader-screen-helpers";
/** One of the bar's few buttons, sharing its width evenly. */
function BarButton({
  label,
  accessibilityLabel = label,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      className="items-center justify-center"
      style={{
        // As wide as its words need, then an even share of what is left.
        flexGrow: 1,
        flexShrink: 1,
        minHeight: 44,
        paddingHorizontal: 8,
        borderRadius: Radius,
        backgroundColor: colors.fill,
      }}
    >
      <Text
        numberOfLines={1}
        style={{
          fontFamily: Fonts.strong,
          fontSize: 14,
          color: colors.textPrimary,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function ReaderBottomBar({
  bookId,
  chromeBg,
  touches,
  isTablet,
  progress,
  chapterTitle,
  chapter,
  clubName,
  presenceCount,
  sleepTimer,
  sleepRemainingMs,
  onJump,
  onOpenClub,
  onOpenMenu,
}: {
  bookId: string;
  chromeBg: string;
  /** Keep the bar up while it is touched. */
  touches: ViewProps;
  isTablet: boolean;
  progress: number;
  chapterTitle: string;
  chapter: ReturnType<typeof useReaderChapter>;
  clubName: string | null;
  presenceCount: number;
  sleepTimer: SleepTimerOption | null;
  sleepRemainingMs: number | null;
  onJump: (fraction: number) => void;
  onOpenClub: () => void;
  onOpenMenu: (view: MenuView) => void;
}) {
  const colors = useColors();
  const sleepLeft =
    sleepTimer?.kind === "minutes" ? formatRemaining(sleepRemainingMs ?? 0) : "End of chapter";
  const words = {
    fontFamily: Fonts.ui,
    fontSize: 14,
    color: colors.textSecondary,
  };
  return (
    <Screen
      bare
      edges={["bottom"]}
      pointerEvents="box-none"
      className="absolute bottom-0 left-0 right-0"
    >
      <View
        {...touches}
        style={{
          backgroundColor: chromeBg,
          paddingHorizontal: isTablet ? 24 : 16,
          paddingTop: isTablet ? 14 : 10,
          paddingBottom: isTablet ? 16 : 12,
        }}
      >
        <FromWriter bookId={bookId} />
        <View className="flex-row items-center" style={{ gap: 12, marginBottom: 4 }}>
          <Text numberOfLines={1} style={[words, { flex: 1 }]}>
            {chapterTitle || "Progress"}
          </Text>
          {sleepTimer ? (
            <View
              accessible
              accessibilityLabel={`Sleep timer: ${sleepLeft}`}
              className="flex-row items-center"
              style={{ gap: 4 }}
            >
              <Moon color={colors.textSecondary} size={14} weight="fill" />
              <Text style={words}>{sleepLeft}</Text>
            </View>
          ) : null}
          <Text
            accessibilityLabel={`${Math.round(progress * 100)} percent read`}
            style={[words, { fontFamily: Fonts.strong, color: colors.textPrimary }]}
          >
            {Math.round(progress * 100)}%
          </Text>
        </View>
        <ProgressSlider value={progress} onSlidingComplete={onJump} />
        <View className="flex-row flex-wrap" style={{ gap: 8, marginTop: 8 }}>
          {clubName !== null ? (
            <BarButton
              label={presenceCount > 0 ? `${presenceCount} reading` : "Club"}
              accessibilityLabel={
                presenceCount > 0
                  ? `${clubName} club panel, ${presenceCount} reading`
                  : `${clubName} club panel`
              }
              onPress={onOpenClub}
            />
          ) : null}
          <BarButton label="Companion" onPress={() => onOpenMenu("companion")} />
          <BarButton
            label="More"
            accessibilityLabel="More actions"
            onPress={() => onOpenMenu("secondary")}
          />
        </View>
        {chapter ? (
          <View className="flex-row flex-wrap items-center" style={{ gap: 12, marginTop: 12 }}>
            <Text
              accessibilityLiveRegion="polite"
              style={{
                // Under large type the button goes below the line instead of squeezing it to a word a row.
                flexGrow: 1,
                flexShrink: 1,
                flexBasis: 130,
                fontFamily: Fonts.ui,
                fontSize: 14,
                color: chapter.failed ? colors.error : colors.textSecondary,
              }}
            >
              {chapter.failed ??
                (chapter.next
                  ? `Next is chapter ${chapter.number + 1}.${chapter.next.minutes === null ? "" : `\nIt is ${readingTime(chapter.next.minutes)}.`}`
                  : "This is the last chapter.")}
            </Text>
            <Pressable
              onPress={() => void chapter.finish()}
              disabled={chapter.finishing}
              accessibilityRole="button"
              accessibilityState={{ disabled: chapter.finishing }}
              className="rounded-lg justify-center px-5"
              style={{ minHeight: 52, maxWidth: "100%", backgroundColor: colors.textPrimary }}
            >
              <Text style={{ fontFamily: Fonts.strong, fontSize: 16, color: colors.bgSurface }}>
                Finish chapter {chapter.number}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </Screen>
  );
}
