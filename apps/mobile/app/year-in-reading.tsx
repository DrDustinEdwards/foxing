import { useLeave } from "@/lib/use-leave";
import { useNow } from "@/components/ui/form-parts";
import { MONTH_NAMES, useRecap, useStreak } from "@foxing/client";
import { WORDS_PER_MINUTE, WORDS_PER_PAGE, count } from "@foxing/client/read-words";
import { type ReactNode, useEffect, useState } from "react";
import {
  ActivityIndicator,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import {
  X as XIcon,
  Share as ShareIcon,
  Flame,
  Highlighter,
  Sparkle,
  Books,
  Clock,
} from "phosphor-react-native";
import { ErrorState } from "@/components/ui/error-state";
import { Screen } from "@/components/ui/screen";
import { Title } from "@/components/ui/title";
import { Wordmark } from "@/components/ui/wordmark";
import { Colors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Radius } from "@/constants/shape";
import { shareText } from "@/lib/share-file";
import { getUserPrefs } from "@/lib/user-prefs";

const SLIDE_COUNT = 6;

const C = Colors.dark;

export default function YearInReadingScreen() {
  const leave = useLeave();
  const year = new Date(useNow()).getFullYear();

  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const recap = useRecap(year);
  // Unknown until it loads: never shown or shared as none.
  const longestStreak = useStreak().data?.longestStreak;
  // The pace this phone has measured, once it has.
  const [pace, setPace] = useState(WORDS_PER_MINUTE);
  useEffect(() => {
    void getUserPrefs().then((prefs) => setPace(prefs.calibratedWpm ?? WORDS_PER_MINUTE));
  }, []);

  const close = (
    <Pressable
      onPress={leave}
      hitSlop={10}
      style={{ padding: 6 }}
      accessibilityRole="button"
      accessibilityLabel="Close"
    >
      <XIcon color={C.textPrimary} size={20} />
    </Pressable>
  );
  if (!recap.data)
    return (
      <Screen style={{ backgroundColor: C.bgBase }}>
        <StatusBar style="light" />
        <View style={{ paddingHorizontal: 12, paddingVertical: 8 }}>{close}</View>
        {recap.isPending ? (
          <ActivityIndicator color={C.brandUi} style={{ marginTop: 24 }} />
        ) : (
          <ErrorState query={recap} />
        )}
      </Screen>
    );

  const { monthly, genres, mostHighlighted } = recap.data;
  const { booksFinished, totalWords } = recap.data.recap;
  const pages = Math.round(totalWords / WORDS_PER_PAGE);
  const hours = Math.round(totalWords / pace / 60);
  const topGenre = genres[0]?.name;

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) =>
    setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
  const share = () =>
    shareText(
      longestStreak === undefined
        ? `My ${year} on Foxing: ${count(booksFinished, "book")} and about ${count(pages, "page")}.`
        : `My ${year} on Foxing: ${count(booksFinished, "book")}, about ${count(pages, "page")}, and a longest streak of ${count(longestStreak, "day")} (all time).`,
    );

  return (
    <Screen style={{ backgroundColor: C.bgBase }}>
      {/* The screen is dark in both schemes, so the status bar's words are light in both. */}
      <StatusBar style="light" />
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 12,
          paddingVertical: 8,
        }}
      >
        {close}
        <View style={{ flexDirection: "row", gap: 4 }}>
          {Array.from({ length: SLIDE_COUNT }).map((_, i) => (
            <View
              key={i}
              style={{
                width: 18,
                height: 3,
                borderRadius: 2,
                backgroundColor: i === index ? C.brandUi : C.bgSunken,
              }}
            />
          ))}
        </View>
        <Pressable
          onPress={share}
          hitSlop={10}
          style={{ padding: 6 }}
          accessibilityRole="button"
          accessibilityLabel="Share your year"
        >
          <ShareIcon color={C.textPrimary} size={20} />
        </Pressable>
      </View>

      <ScrollView
        horizontal
        pagingEnabled
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsHorizontalScrollIndicator={false}
        style={{ flex: 1 }}
      >
        {/* Slide 1, total books */}
        <Slide width={width}>
          <Text style={styles.heroNumber}>{booksFinished}</Text>
          <Text style={styles.heroLabel}>
            book{booksFinished === 1 ? "" : "s"} finished in {year}
          </Text>
        </Slide>

        {/* Slide 2, pages + hours */}
        <Slide width={width}>
          <Text style={styles.heroLabel}>about</Text>
          <Text style={styles.heroNumber} adjustsFontSizeToFit numberOfLines={1}>
            {pages.toLocaleString()}
          </Text>
          <Text style={styles.heroLabel}>
            page{pages === 1 ? "" : "s"} in the books you finished
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", marginTop: 18, gap: 6 }}>
            <Clock color={C.brandUi} size={16} />
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: C.textSecondary }}>
              about {count(hours, "hour")} of reading
            </Text>
          </View>
        </Slide>

        {/* Slide 3, top genre */}
        <Slide width={width}>
          <HeroTitle>{topGenre ?? "No top genre yet"}</HeroTitle>
          <View style={{ flexDirection: "row", alignItems: "center", marginTop: 12, gap: 6 }}>
            <Books color={C.brandUi} size={16} />
            <Text style={{ fontFamily: Fonts.ui, fontSize: 13, color: C.textSecondary }}>
              {topGenre ? "top genre" : "Finish a book to see your top genre."}
            </Text>
          </View>
        </Slide>

        {/* Slide 4, longest streak and the books finished each month */}
        <Slide width={width}>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
            <Text style={styles.heroNumber}>{longestStreak ?? "…"}</Text>
            <Flame color={C.brandUi} size={28} weight="fill" />
          </View>
          <Text style={styles.heroLabel}>
            day{longestStreak === 1 ? "" : "s"} in your longest streak, all time
          </Text>
          <View
            style={{
              flexDirection: "row",
              alignItems: "flex-end",
              gap: 6,
              marginTop: 24,
              height: 72,
            }}
            accessible
            accessibilityLabel={`Books finished each month: ${monthly.map((n, i) => `${MONTH_NAMES[i]} ${n}`).join(", ")}`}
          >
            {monthly.map((n, i) => (
              <View key={MONTH_NAMES[i]} style={{ alignItems: "center", gap: 4 }}>
                <View
                  style={{
                    width: 14,
                    height: Math.max(4, (n / Math.max(1, ...monthly)) * 56),
                    borderRadius: 3,
                    backgroundColor: n > 0 ? C.brandUi : C.bgSunken,
                  }}
                />
                <Text style={{ fontFamily: Fonts.ui, fontSize: 12, color: C.textSecondary }}>
                  {MONTH_NAMES[i][0]}
                </Text>
              </View>
            ))}
          </View>
          <Text
            style={{ fontFamily: Fonts.ui, fontSize: 12, color: C.textSecondary, marginTop: 8 }}
          >
            Books finished each month
          </Text>
        </Slide>

        {/* Slide 5, most highlighted */}
        <Slide width={width}>
          {mostHighlighted ? (
            <>
              <HeroTitle size={26} numberOfLines={3}>
                {mostHighlighted.title}
              </HeroTitle>
              <Text
                style={{
                  fontFamily: Fonts.ui,
                  fontSize: 14,
                  color: C.textSecondary,
                  marginTop: 6,
                }}
                numberOfLines={1}
              >
                {mostHighlighted.author}
              </Text>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  marginTop: 16,
                  gap: 6,
                }}
              >
                <Highlighter color={C.brandUi} size={16} />
                <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: C.textSecondary }}>
                  {count(mostHighlighted.count, "highlight")}, the most of any book
                </Text>
              </View>
            </>
          ) : (
            <HeroTitle>No highlights this year</HeroTitle>
          )}
        </Slide>

        {/* Slide 6, outro */}
        <Slide width={width}>
          <Sparkle color={C.brandUi} size={24} weight="regular" />
          <View style={{ marginTop: 16 }}>
            <Wordmark height={64} tone="night" />
          </View>
          <Text
            style={{
              fontFamily: Fonts.strong,
              fontSize: 18,
              color: C.textPrimary,
              marginTop: 12,
              textAlign: "center",
            }}
          >
            just finish the foxing book.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={share}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              paddingHorizontal: 22,
              paddingVertical: 12,
              borderRadius: Radius,
              backgroundColor: C.brandUi,
              marginTop: 36,
            }}
          >
            <ShareIcon color={C.textOnBrand} size={16} weight="regular" />
            <Text style={{ fontFamily: Fonts.uiMedium, color: C.textOnBrand, fontSize: 14 }}>
              Share your {year}
            </Text>
          </Pressable>
        </Slide>
      </ScrollView>
    </Screen>
  );
}

function Slide({ width, children }: { width: number; children: ReactNode }) {
  return (
    <View
      style={{
        width,
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 32,
      }}
    >
      {children}
    </View>
  );
}

const styles = {
  heroNumber: {
    fontFamily: Fonts.heavy,
    fontSize: 96,
    color: C.textPrimary,
    lineHeight: 100,
  } as const,
  heroLabel: {
    fontFamily: Fonts.ui,
    fontSize: 16,
    color: C.textSecondary,
    marginTop: 4,
  } as const,
};

const HeroTitle = ({
  size = 34,
  ...text
}: {
  size?: number;
  numberOfLines?: number;
  children: string;
}) => <Title size={size} color={C.textPrimary} style={{ textAlign: "center" }} {...text} />;
