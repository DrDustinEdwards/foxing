import { Screen } from "@/components/ui/screen";
import { readingTime } from "@/lib/chapters";
import { View, Text, Pressable, type ViewProps } from "react-native";
import { BookmarkSimple } from "phosphor-react-native";
import { ProgressBar } from "@/components/ui/progress-bar";
import type { useReaderChapter } from "@/components/reader/use-reader-chapter";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

interface ReaderTopBarProps {
  chromeBg: string;
  /** Keep the bar up while it is touched. */
  touches: ViewProps;
  isTablet: boolean;
  bookTitle: string;
  chapterTitle: string;
  chapter: ReturnType<typeof useReaderChapter>;
  isCurrentBookmarked: boolean;
  onBack: () => void;
  onOpenGoTo: () => void;
  onOpenSettings: () => void;
  onBookmarkTap: () => void;
}

export function ReaderTopBar({
  chromeBg,
  touches,
  isTablet,
  bookTitle,
  chapterTitle,
  chapter,
  isCurrentBookmarked,
  onBack,
  onOpenGoTo,
  onOpenSettings,
  onBookmarkTap,
}: ReaderTopBarProps) {
  const colors = useColors();
  return (
    <Screen bare edges={["top"]} pointerEvents="box-none" className="absolute top-0 left-0 right-0">
      <View
        {...touches}
        style={{
          backgroundColor: chromeBg,
          paddingHorizontal: isTablet ? 24 : 12,
          paddingTop: isTablet ? 10 : 6,
          paddingBottom: isTablet ? 8 : 6,
        }}
      >
        <View className="flex-row items-center" style={{ gap: 8 }}>
          <Pressable
            onPress={onBack}
            hitSlop={8}
            className="px-2 justify-center"
            style={{ minHeight: 44 }}
            accessibilityRole="button"
            accessibilityLabel="Close the book"
          >
            <Text style={{ fontFamily: Fonts.strong, fontSize: 16, color: colors.textPrimary }}>
              Close
            </Text>
          </Pressable>
          {/* The title is the Go To affordance: it opens the contents and location sheet. */}
          <Pressable
            onPress={onOpenGoTo}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Table of contents and location"
            style={{
              flex: 1,
              minHeight: 44,
              alignItems: "center",
              justifyContent: "center",
              paddingHorizontal: 6,
            }}
          >
            <Text
              numberOfLines={1}
              style={{ fontFamily: Fonts.ui, fontSize: 15, color: colors.textSecondary }}
            >
              {chapter ? `${bookTitle}, chapter ${chapter.number}` : bookTitle}
            </Text>
            {!chapter && chapterTitle ? (
              <Text
                numberOfLines={1}
                style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textSecondary }}
              >
                {chapterTitle}
              </Text>
            ) : null}
          </Pressable>
          <Pressable
            onPress={onBookmarkTap}
            className="items-center justify-center"
            style={{ width: 44, height: 44 }}
            accessibilityRole="button"
            accessibilityLabel={isCurrentBookmarked ? "Remove bookmark" : "Add bookmark"}
          >
            <BookmarkSimple
              color={colors.textPrimary}
              size={22}
              weight={isCurrentBookmarked ? "fill" : "regular"}
            />
          </Pressable>
          <Pressable
            onPress={onOpenSettings}
            className="items-center justify-center rounded-lg"
            style={{ width: 44, height: 44, backgroundColor: colors.fill }}
            accessibilityRole="button"
            accessibilityLabel="Reading typography and layout"
          >
            <Text style={{ fontFamily: Fonts.strong, fontSize: 16, color: colors.textPrimary }}>
              Aa
            </Text>
          </Pressable>
        </View>
        {chapter ? (
          <View className="px-2 pt-1" style={{ gap: 4 }}>
            <ProgressBar ratio={chapter.through} />
            {chapter.minutesLeft !== null ? (
              <Text style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary }}>
                {readingTime(chapter.minutesLeft)} left in this chapter
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </Screen>
  );
}
