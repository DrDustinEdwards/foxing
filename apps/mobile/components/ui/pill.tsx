import { Pressable, Text } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export function Pill({
  label,
  active,
  onPress,
  onLongPress,
  compact = false,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  compact?: boolean;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={onLongPress ? 350 : undefined}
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
