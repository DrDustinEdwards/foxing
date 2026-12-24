import { Screen } from "@/components/ui/screen";
import { View, Text, Pressable, type ViewProps } from "react-native";
import { CaretUp, Moon, Sparkle } from "phosphor-react-native";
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
        <ProgressSlider value={progress} onSlidingComplete={onJump} />
        <View className="flex-row items-center" style={{ marginTop: 8 }}>
          {clubName !== null ? (
            <Pressable
              onPress={onOpenClub}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={`${clubName} club panel`}
              style={{
                flexDirection: "row",
                alignItems: "center",
                paddingVertical: 2,
                paddingHorizontal: 8,
                borderRadius: Radius,
                backgroundColor: colors.fill,
                marginRight: 8,
              }}
            >
              <View
                style={{
                  width: 16,
                  height: 16,
                  borderRadius: 8,
                  backgroundColor: colors.bgSunken,
                  alignItems: "center",
                  justifyContent: "center",
                  marginRight: 4,
                }}
              >
                <Text
                  style={{
                    fontFamily: Fonts.strong,
                    fontSize: 9,
                    color: colors.textPrimary,
                  }}
                >
                  {(clubName[0] ?? "?").toUpperCase()}
                </Text>
              </View>
              <Text
                style={{
                  fontFamily: Fonts.uiMedium,
                  fontSize: 11,
                  color: colors.textPrimary,
                }}
              >
                {presenceCount > 0 ? `${presenceCount} reading` : "Club"}
              </Text>
            </Pressable>
          ) : null}
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              fontFamily: Fonts.ui,
              fontSize: 12,
              color: colors.textSecondary,
            }}
          >
            {chapterTitle || "Progress"}
          </Text>
          <Text
            accessibilityLabel={`${Math.round(progress * 100)} percent read`}
            style={{
              fontFamily: Fonts.uiMedium,
              fontSize: 12,
              color: colors.textPrimary,
              marginRight: 8,
            }}
          >
            {Math.round(progress * 100)}%
          </Text>
          {sleepTimer ? (
            <View
              accessible
              accessibilityLabel={`Sleep timer: ${sleepLeft}`}
              className="flex-row items-center"
              style={{
                gap: 4,
                marginRight: 8,
                paddingHorizontal: 6,
                paddingVertical: 2,
                borderRadius: 4,
                backgroundColor: colors.fill,
              }}
            >
              <Moon color={colors.textPrimary} size={12} weight="fill" />
              <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 11, color: colors.textPrimary }}>
                {sleepLeft}
              </Text>
            </View>
          ) : null}
          <Pressable
            onPress={() => onOpenMenu("companion")}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Companion"
            style={{
              // With a club and a sleep timer beside it on a small phone, the word gives way before More is pushed off.
              flexShrink: 1,
              minWidth: 36,
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: 10,
              paddingVertical: 4,
              marginRight: 6,
              borderRadius: Radius,
              backgroundColor: colors.fill,
            }}
          >
            <Sparkle color={colors.textPrimary} size={16} />
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                fontFamily: Fonts.uiMedium,
                fontSize: 12,
                color: colors.textPrimary,
                marginLeft: 4,
              }}
            >
              Companion
            </Text>
          </Pressable>
          <Pressable
            onPress={() => onOpenMenu("secondary")}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="More actions"
            style={{ paddingHorizontal: 6, paddingVertical: 4 }}
          >
            <CaretUp color={colors.textPrimary} size={20} weight="regular" />
          </Pressable>
        </View>
        {chapter ? (
          <View className="flex-row flex-wrap items-center" style={{ gap: 12, marginTop: 12 }}>
            <Text
              accessibilityLiveRegion="polite"
              style={{
                // Under large type the button goes below the line instead of squeezing it to a word a row.
                flexGrow: 1,
                flexShrink: 1,
                flexBasis: 90,
                fontFamily: Fonts.ui,
                fontSize: 14,
                color: chapter.failed ? colors.error : colors.textSecondary,
              }}
            >
              {chapter.failed ??
                (chapter.next
                  ? `Next is chapter ${chapter.number + 1}.${chapter.next.minutes === null ? "" : ` It is ${readingTime(chapter.next.minutes)}.`}`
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
