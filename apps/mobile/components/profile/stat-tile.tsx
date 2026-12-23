import { useColors } from "@/constants/colors";
import { Pressable, Text, View } from "react-native";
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
      style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 4 }}
    >
      <Text
        style={{
          fontFamily: Fonts.displayBold,
          fontSize: 20,
          color: colors.textPrimary,
        }}
      >
        {value === undefined ? "…" : compact.format(value)}
      </Text>
      <Text
        style={{
          fontFamily: Fonts.ui,
          fontSize: 11,
          color: colors.textTertiary,
          marginTop: 2,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function Divider() {
  const colors = useColors();
  return <View style={{ width: 1, backgroundColor: colors.borderSubtle, marginVertical: 4 }} />;
}
