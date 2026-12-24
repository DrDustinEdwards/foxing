// A book just finished: the fox field, the cover, and what it took.
import { useBookChapters } from "@foxing/client";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Image, Pressable, ScrollView, Text, View } from "react-native";
import { Screen } from "@/components/ui/screen";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { CoverRadius } from "@/constants/shape";
import { bodyChapters, minutesOf } from "@/lib/chapters";

export function BookDone({
  bookId,
  title,
  coverUrl,
  days,
  onShare,
}: {
  bookId: string;
  title: string;
  coverUrl: string | null;
  days: number | null;
  onShare: () => void;
}) {
  const colors = useColors();
  const router = useRouter();
  const chapters = bodyChapters(useBookChapters(bookId).data);
  const hours = Math.round(minutesOf(chapters) / 60);
  const stats = [
    chapters.length > 1 ? [chapters.length, "chapters"] : null,
    days ? [days, days === 1 ? "day" : "days"] : null,
    hours ? [hours, hours === 1 ? "hour" : "hours"] : null,
  ].filter((s) => s !== null);
  const button = (label: string, fill: string, ink: string, onPress: () => void) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      className="rounded-lg items-center justify-center"
      style={{ minHeight: 56, backgroundColor: fill }}
    >
      <Text style={{ fontFamily: Fonts.strong, fontSize: 17, color: ink }}>{label}</Text>
    </Pressable>
  );
  return (
    <Screen style={{ backgroundColor: colors.field }}>
      {/* The status bar's words sit on the fox field. */}
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 20 }}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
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
              width: 200,
              height: 300,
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
        <View style={{ gap: 10 }}>
          {button("Share the card", "#1B1B1D", "#F3F3F1", onShare)}
          {button("Pick the next one", "#FFFFFF", "#1B1B1D", () =>
            router.replace("/(tabs)/browse"),
          )}
        </View>
      </ScrollView>
    </Screen>
  );
}
