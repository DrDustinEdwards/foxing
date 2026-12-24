import { ActivityIndicator, Pressable, Text } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Radius } from "@/constants/shape";

/** Fox for the one thing to do next; `quiet` for the rest; the `ink` and `white` tones where fox or gray would not show. */
export function Button({
  label,
  quiet,
  onDark,
  tone,
  destructive,
  disabled,
  busy,
  wide,
  grow,
  expanded,
  link,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  quiet?: boolean;
  /** A quiet one on a dark block. */
  onDark?: boolean;
  tone?: "ink" | "white";
  destructive?: boolean;
  disabled?: boolean;
  /** A spinner stands in for the label while the press is answered. */
  busy?: boolean;
  /** As wide as the page: a form's one step. */
  wide?: boolean;
  /** As wide as its words need, then an even share of what is left of its row. */
  grow?: boolean;
  /** For a button that opens and closes what is under it. */
  expanded?: boolean;
  /** Goes to a page outside the app. */
  link?: boolean;
  /** For a row of the same button: says whose it is. */
  accessibilityLabel?: string;
  onPress: () => void;
}) {
  const colors = useColors();
  const [fill, ink] = tone
    ? { ink: [colors.inkFill, colors.textOnDark], white: [colors.whiteFill, colors.inkFill] }[tone]
    : onDark
      ? [colors.fillOnDark, colors.textOnDark]
      : quiet
        ? [colors.fill, destructive ? colors.error : colors.textPrimary]
        : [destructive ? colors.error : colors.brandUi, colors.textOnBrand];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole={link ? "link" : "button"}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled || !!busy, busy, expanded }}
      hitSlop={4}
      className="px-4 items-center justify-center"
      style={{
        minHeight: wide ? 56 : 44,
        borderRadius: Radius,
        alignSelf: wide ? "stretch" : "flex-start",
        flexGrow: grow ? 1 : undefined,
        flexShrink: grow ? 1 : undefined,
        // In a row a long label, or large type, wraps instead of running off the card.
        maxWidth: "100%",
        paddingVertical: 8,
        opacity: disabled ? 0.6 : 1,
        backgroundColor: fill,
      }}
    >
      {busy ? (
        <ActivityIndicator color={ink} />
      ) : (
        <Text
          style={{
            fontFamily: Fonts.strong,
            fontSize: wide ? 17 : 15,
            color: ink,
            textAlign: "center",
          }}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}
