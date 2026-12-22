import { Pressable, Text } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** A pill button: filled for the one thing to do next, `quiet` for the rest. */
export function Button({
  label,
  quiet,
  disabled,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  quiet?: boolean;
  disabled?: boolean;
  /** For a row of the same button: says whose it is. */
  accessibilityLabel?: string;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      className="px-4 py-2 rounded-full border"
      style={{
        alignSelf: "flex-start",
        opacity: disabled ? 0.6 : 1,
        backgroundColor: quiet ? "transparent" : colors.brandUi,
        borderColor: quiet ? colors.borderInteractive : colors.brandUi,
      }}
    >
      <Text
        style={{
          fontFamily: Fonts.uiMedium,
          fontSize: 14,
          color: quiet ? colors.textPrimary : colors.textOnBrand,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
