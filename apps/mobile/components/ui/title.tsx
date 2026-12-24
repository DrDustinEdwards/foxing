import type { ReactNode } from "react";
import { type StyleProp, Text, type TextProps, type TextStyle } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** A headline or a section head: condensed capitals. A screen reader hears the words as written. */
export function Title({
  size = 35,
  color,
  style,
  children,
  ...text
}: TextProps & { size?: number; color?: string }) {
  const colors = useColors();
  return (
    <Text
      accessibilityRole="header"
      // Display capitals are large already: grown to the system's largest sizes, one word no longer fits a phone.
      maxFontSizeMultiplier={1.3}
      {...text}
      style={[
        {
          fontFamily: Fonts.title,
          fontSize: size,
          lineHeight: Math.round(size * 1.02),
          textTransform: "uppercase",
          color: color ?? colors.textPrimary,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

/** The head of one part of a read's or a club's page. */
export function SectionTitle({
  style,
  children,
}: {
  style?: StyleProp<TextStyle>;
  children: ReactNode;
}) {
  return (
    <Title size={32} style={[{ marginTop: 24, marginBottom: 10 }, style]}>
      {children}
    </Title>
  );
}
