import { View, Text } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { SectionBlock } from "@/components/ui/section-label";
import { CARD } from "@/components/ui/card";
import { weekdayText } from "@/components/ui/form-parts";

/** Minutes read on each of the last seven days. */
export function WeeklySummaryCard({ days }: { days: { day: number; minutes: number }[] }) {
  const colors = useColors();
  const most = Math.max(1, ...days.map((d) => d.minutes));
  return (
    <SectionBlock title="Minutes read, last 7 days" inset={0}>
      <View
        accessible
        accessibilityLabel={days
          .map((d) => `${weekdayText(d.day, "long")}, ${d.minutes}`)
          .join("; ")}
        className={`${CARD} p-4`}
      >
        <View className="flex-row justify-between" style={{ height: 100, marginBottom: 6 }}>
          {days.map((d) => {
            const ratio = d.minutes / most;
            return (
              <View key={d.day} style={{ flex: 1, alignItems: "center" }}>
                <View style={{ flex: 1, justifyContent: "flex-end", width: "70%" }}>
                  <View
                    style={{
                      height: `${Math.max(2, Math.round(ratio * 100))}%`,
                      backgroundColor: d.minutes > 0 ? colors.brandUi : colors.bgSunken,
                      borderRadius: 4,
                    }}
                  />
                </View>
              </View>
            );
          })}
        </View>
        <View className="flex-row justify-between" style={{ marginTop: 2 }}>
          {days.map((d) => (
            <View key={d.day} style={{ flex: 1, alignItems: "center" }}>
              <Text style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textSecondary }}>
                {weekdayText(d.day, "narrow")}
              </Text>
              <Text style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textSecondary }}>
                {d.minutes}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </SectionBlock>
  );
}
