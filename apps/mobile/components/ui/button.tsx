import { ActivityIndicator, Pressable, Text } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** A pill button: filled for the one thing to do next, `quiet` for the rest. */
export function Button({
  label,
  quiet,
  destructive,
  disabled,
  busy,
  wide,
  expanded,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  quiet?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  /** A spinner stands in for the label while the press is answered. */
  busy?: boolean;
  /** As wide as the page: a form's one step. */
  wide?: boolean;
  /** For a button that opens and closes what is under it. */
  expanded?: boolean;
  /** For a row of the same button: says whose it is. */
  accessibilityLabel?: string;
  onPress: () => void;
}) {
  const colors = useColors();
  const fill = destructive ? colors.error : colors.brandUi;
  const ink = quiet ? colors.textPrimary : colors.textOnBrand;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled || !!busy, busy, expanded }}
      hitSlop={4}
      className={`px-4 rounded-full border items-center ${wide ? "py-4" : "py-2"}`}
      style={{
        alignSelf: wide ? "stretch" : "flex-start",
        opacity: disabled ? 0.6 : 1,
        backgroundColor: quiet ? "transparent" : fill,
        borderColor: quiet ? colors.borderInteractive : fill,
      }}
    >
      {busy ? (
        <ActivityIndicator color={ink} />
      ) : (
        <Text style={{ fontFamily: Fonts.uiMedium, fontSize: wide ? 16 : 14, color: ink }}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}
