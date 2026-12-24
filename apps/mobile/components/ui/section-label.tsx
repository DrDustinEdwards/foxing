import { type ReactNode } from "react";
import {
  Pressable,
  type StyleProp,
  Text,
  type TextProps,
  View,
  type ViewStyle,
} from "react-native";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { CaretRight } from "phosphor-react-native";

/** The words over a field or a few rows inside a sheet or a card. Spacing is the caller's. */
export function SectionLabel({ children, style, ...text }: TextProps) {
  const colors = useColors();
  return (
    <Text
      accessibilityRole="header"
      {...text}
      style={[
        {
          fontFamily: Fonts.strong,
          fontSize: 14,
          color: colors.textPrimary,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

/** A section head over its content, with the gap the lists on a screen share. */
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
    <View style={[{ marginTop: 28 }, style]}>
      <View
        className="flex-row items-center justify-between"
        style={{ marginBottom: 14, paddingHorizontal: inset, gap: 12 }}
      >
        <Title style={{ flexShrink: 1 }}>{title}</Title>
        {action ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${action.label}: ${title}`}
            onPress={action.onPress}
            hitSlop={12}
            className="flex-row items-center gap-1"
          >
            <Text style={{ fontFamily: Fonts.strong, fontSize: 15, color: colors.brandText }}>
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
