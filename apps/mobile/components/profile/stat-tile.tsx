import { CARD } from "@/components/ui/card";
import { useColors } from "@/constants/colors";
import { Pressable, Text, View } from "react-native";
import { Title } from "@/components/ui/title";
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
  const inside = (
    <>
      <Title size={48} accessibilityRole="text">
        {value === undefined ? "…" : compact.format(value)}
      </Title>
      <Text style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary }}>
        {label}
      </Text>
    </>
  );
  const box = { className: `${CARD} px-3 py-4`, style: { flex: 1, gap: 2 } };
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} {...box}>
      {inside}
    </Pressable>
  ) : (
    <View accessible {...box}>
      {inside}
    </View>
  );
}
