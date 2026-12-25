// A book just finished: the fox field, the cover, and what it took.
import { useBookChapters } from "@foxing/client";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Image, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { ChapterBars } from "@/components/book/chapter-bars";
import { Button } from "@/components/ui/button";
import { Screen } from "@/components/ui/screen";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { CoverRadius } from "@/constants/shape";
import { bodyChapters, minutesOf } from "@/lib/chapters";
import { useLeave } from "@/lib/use-leave";

export function BookDone({
  bookId,
  title,
  coverUrl,
  days,
  next,
  onShare,
}: {
  bookId: string;
  title: string;
  coverUrl: string | null;
  days: number | null;
  /** The next book of its series, when it has one. */
  next: { slug: string; title: string } | null;
  onShare: () => void;
}) {
  const colors = useColors();
  const router = useRouter();
  const leave = useLeave();
  // What is left of the screen once the headline, numbers and buttons have theirs.
  const coverHeight = Math.min(300, Math.max(150, useWindowDimensions().height - 640));
  const chapters = bodyChapters(useBookChapters(bookId).data);
  const hours = Math.round(minutesOf(chapters) / 60);
  const stats = [
    chapters.length > 1 ? [chapters.length, "chapters"] : null,
    days ? [days, days === 1 ? "day" : "days"] : null,
    hours ? [hours, hours === 1 ? "hour" : "hours"] : null,
  ].filter((s) => s !== null);
  return (
    <Screen style={{ backgroundColor: colors.field }}>
      {/* The status bar's words sit on the fox field. */}
      <StatusBar style="light" />
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
        <Pressable
          onPress={leave}
          hitSlop={10}
          accessibilityRole="button"
          className="self-start justify-center"
          style={{ minHeight: 44 }}
        >
          <Text
            style={{
              fontFamily: Fonts.strong,
              fontSize: 16,
              color: colors.textOnField,
            }}
          >
            Close
          </Text>
        </Pressable>
      </View>
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 20, gap: 20 }}
      >
        <Title size={64} color={colors.textOnField}>
          You finished the foxing book.
        </Title>
        {coverUrl ? (
          <Image
            source={{ uri: coverUrl }}
            accessibilityRole="image"
            accessibilityLabel={`${title} book cover`}
            style={{
              alignSelf: "center",
              width: (coverHeight * 2) / 3,
              height: coverHeight,
              borderRadius: CoverRadius,
              transform: [{ rotate: "-3deg" }],
            }}
          />
        ) : (
          <Title size={32} color={colors.textOnField}>
            {title}
          </Title>
        )}
        {stats.length > 0 ? (
          <View className="flex-row">
            {stats.map(([value, label]) => (
              <View key={label} accessible style={{ flex: 1 }}>
                <Title size={56} color={colors.textOnField} accessibilityRole="text">
                  {value}
                </Title>
                <Text
                  style={{
                    fontFamily: Fonts.ui,
                    fontSize: 16,
                    color: colors.textOnField,
                  }}
                >
                  {label}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
        {chapters.length > 1 ? (
          <ChapterBars
            chapters={chapters}
            read={chapters.length}
            onFox
            label={`All ${chapters.length} chapters read`}
          />
        ) : null}
      </ScrollView>
      {/* The screen's safe area is under this. */}
      <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16, gap: 10 }}>
        <Button wide tone="ink" label="Share the card" onPress={onShare} />
        <Button
          wide
          tone="white"
          label={next ? `Next in the series: ${next.title}` : "Pick the next one"}
          onPress={() => router.replace(next ? `/book/${next.slug}` : "/(tabs)/browse")}
        />
      </View>
    </Screen>
  );
}
