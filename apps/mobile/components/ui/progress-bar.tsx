import { View } from "react-native";
import { useColors } from "@/constants/colors";

export function ProgressBar({ ratio }: { ratio: number }) {
  const colors = useColors();
  // NaN (0 of 0) is nothing done.
  const percent = Math.round(Math.min(1, Math.max(0, ratio || 0)) * 100);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={{
        height: 6,
        borderRadius: 3,
        backgroundColor: colors.bgSunken,
        overflow: "hidden",
      }}
    >
      <View
        style={{
          height: 6,
          width: `${percent}%`,
          backgroundColor: colors.brandUi,
        }}
      />
    </View>
  );
}
