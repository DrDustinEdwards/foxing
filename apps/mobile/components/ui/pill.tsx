import { Pressable, Text } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export function Pill({
  label,
  active,
  onPress,
  hold,
  compact = false,
  accessibilityLabel,
}: {
  label: string;
  /** Whether it is the one chosen; left out, the pill only goes somewhere. */
  active?: boolean;
  onPress: () => void;
  /** What holding it does, by name: a screen reader lists it as an action. */
  hold?: { label: string; onPress: () => void };
  compact?: boolean;
  accessibilityLabel?: string;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      hitSlop={6}
      onLongPress={hold?.onPress}
      delayLongPress={hold ? 350 : undefined}
      accessibilityActions={hold ? [{ name: "hold", label: hold.label }] : undefined}
      onAccessibilityAction={hold?.onPress}
      className={compact ? "px-3 py-1 rounded-full border" : "px-3 py-2 rounded-full border"}
      style={{
        backgroundColor: active ? colors.bgSelected : colors.bgSurface,
        borderColor: active ? colors.borderBrand : colors.borderSubtle,
      }}
    >
      <Text
        style={{
          fontFamily: Fonts.uiMedium,
          fontSize: 12,
          color: active ? colors.brandText : colors.textSecondary,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
