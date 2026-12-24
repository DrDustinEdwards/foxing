import { useStats } from "@foxing/client";
import { count } from "@foxing/client/read-words";
import { Pressable, Text, View } from "react-native";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Radius } from "@/constants/shape";

const DAYS = ["S", "M", "T", "W", "T", "F", "S"];

/** The last seven days' reading, a circle for each, and under them the reader's streak and goal. */
export function WeekCard({ record, onPress }: { record: string | null; onPress: () => void }) {
  const colors = useColors();
  const week = useStats().data?.week;
  if (!week) return null;
  const total = week.reduce((sum, d) => sum + d.minutes, 0);
  const readOn = week.filter((d) => d.minutes > 0).length;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${count(total, "minute")} read in the last week. ${record ?? ""}`}
      onPress={onPress}
      className="bg-bg-surface-light dark:bg-bg-surface-dark"
      style={{ margin: 12, marginBottom: 0, padding: 18, borderRadius: Radius, gap: 14 }}
    >
      <Title accessibilityRole="text">{count(total, "minute")} this week.</Title>
      <View className="flex-row" style={{ gap: 6 }}>
        {week.map((d, i) => {
          const today = i === week.length - 1;
          const read = d.minutes > 0;
          return (
            <View key={d.day} style={{ flex: 1, alignItems: "center", gap: 6 }}>
              <View
                style={{
                  width: "100%",
                  aspectRatio: 1,
                  borderRadius: 999,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: !read
                    ? colors.bgSunken
                    : today
                      ? colors.brandUi
                      : colors.textPrimary,
                }}
              >
                {read ? (
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={1}
                    style={{
                      paddingHorizontal: 4,
                      fontFamily: Fonts.heavy,
                      // Three digits are set smaller, so they clear the circle's edge.
                      fontSize: d.minutes >= 100 ? 12 : 14,
                      color: today ? colors.textOnBrand : colors.bgSurface,
                    }}
                  >
                    {d.minutes}
                  </Text>
                ) : null}
              </View>
              <Text
                style={{
                  fontFamily: today ? Fonts.heavy : Fonts.uiMedium,
                  fontSize: 13,
                  color: colors.textSecondary,
                }}
              >
                {DAYS[new Date(d.day).getUTCDay()]}
              </Text>
            </View>
          );
        })}
      </View>
      <Text style={{ fontFamily: Fonts.ui, fontSize: 16, color: colors.textSecondary }}>
        You read on {readOn} of the last 7 days.{record ? ` ${record}.` : ""}
      </Text>
    </Pressable>
  );
}
