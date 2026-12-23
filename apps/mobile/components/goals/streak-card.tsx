import type * as W from "@foxing/types";
import { View, Text } from "react-native";
import { Flame } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { SectionBlock } from "@/components/ui/section-label";
import { CARD } from "@/components/ui/card";

export function StreakCard({ streak }: { streak: W.Streak | null }) {
  const colors = useColors();
  return (
    <SectionBlock title="Streak" inset={0}>
      <View className={`${CARD} p-4`}>
        <View className="flex-row items-center">
          <Flame color={colors.brandUi} size={42} weight="fill" />
          <View style={{ marginLeft: 14, flex: 1 }}>
            <Text
              style={{ fontFamily: Fonts.displayBold, fontSize: 36, color: colors.textPrimary }}
            >
              {streak?.currentStreak ?? 0}
            </Text>
            <Text
              style={{
                fontFamily: Fonts.ui,
                fontSize: 12,
                color: colors.textTertiary,
                marginTop: -4,
              }}
            >
              day{(streak?.currentStreak ?? 0) === 1 ? "" : "s"} in a row
            </Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.textPrimary }}>
              {streak?.longestStreak ?? 0}
            </Text>
            <Text style={{ fontFamily: Fonts.ui, fontSize: 11, color: colors.textTertiary }}>
              longest
            </Text>
          </View>
        </View>
      </View>
    </SectionBlock>
  );
}
