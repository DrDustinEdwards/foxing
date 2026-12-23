import { type ReactNode } from "react";
import {
  Pressable,
  type StyleProp,
  Text,
  type TextProps,
  View,
  type ViewStyle,
} from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { CaretRight } from "phosphor-react-native";

// The small uppercase heading above a group of rows, a sheet or a field. Spacing is the caller's.
export function SectionLabel({ children, style, ...text }: TextProps) {
  const colors = useColors();
  return (
    <Text
      accessibilityRole="header"
      {...text}
      style={[
        {
          fontFamily: Fonts.uiMedium,
          fontSize: 12,
          color: colors.textTertiary,
          textTransform: "uppercase",
          letterSpacing: 0.6,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

/** A SectionLabel over its content, with the gap the lists on a screen share. */
export function SectionBlock({
  title,
  inset = 16,
  action,
  style,
  children,
}: {
  title: string;
  inset?: number;
  /** Where the rest of it is. */
  action?: { label: string; onPress: () => void };
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const colors = useColors();
  return (
    <View style={[{ marginTop: 18 }, style]}>
      <View
        className="flex-row items-center justify-between"
        style={{ marginBottom: 10, paddingHorizontal: inset, gap: 12 }}
      >
        <SectionLabel style={{ flexShrink: 1 }}>{title}</SectionLabel>
        {action ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${action.label}: ${title}`}
            onPress={action.onPress}
            hitSlop={12}
            className="flex-row items-center gap-1"
          >
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 12, color: colors.brandText }}>
              {action.label}
            </Text>
            <CaretRight color={colors.brandText} size={12} />
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}
