import { Pressable, Text } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export function Pill({
  label,
  active,
  onPress,
  hold,
  compact = false,
  onCard,
  snug,
  accessibilityLabel,
}: {
  label: string;
  /** Whether it is the one chosen; left out, the pill only goes somewhere. */
  active?: boolean;
  onPress: () => void;
  /** What holding it does, by name: a screen reader lists it as an action. */
  hold?: { label: string; onPress: () => void };
  compact?: boolean;
  /** On a white card, where an unpicked one needs its own shade to be seen. */
  onCard?: boolean;
  /** Less room at the sides, so a short row of them fits a phone. */
  snug?: boolean;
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
      className={`${snug ? "px-1.5" : "px-3"} rounded-lg justify-center`}
      style={{
        minHeight: compact ? 32 : 44,
        backgroundColor: active ? colors.textPrimary : onCard ? colors.fill : colors.bgSurface,
      }}
    >
      <Text
        style={{
          fontFamily: Fonts.strong,
          fontSize: compact ? 13 : 15,
          color: active ? colors.bgSurface : colors.textPrimary,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
