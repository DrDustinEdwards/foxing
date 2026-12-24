import { useColors } from "@/constants/colors";
import { Pressable, Text } from "react-native";
import { Fonts } from "@/constants/fonts";

const compact = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function StatTile({
  value,
  label,
  onPress,
}: {
  /** Not here yet when it is undefined, which is not none. */
  value: number | undefined;
  label: string;
  onPress?: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessible
      accessibilityRole={onPress ? "button" : undefined}
      disabled={!onPress}
      onPress={onPress}
      className="rounded-lg px-3 py-4 bg-bg-surface-light dark:bg-bg-surface-dark"
      style={{ flex: 1, gap: 2 }}
    >
      <Text
        style={{
          fontFamily: Fonts.title,
          fontSize: 48,
          color: colors.textPrimary,
        }}
      >
        {value === undefined ? "…" : compact.format(value)}
      </Text>
      <Text
        style={{
          fontFamily: Fonts.ui,
          fontSize: 13,
          color: colors.textSecondary,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
