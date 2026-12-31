import type { ReactNode } from "react";
import { type StyleProp, Text, type TextProps, type TextStyle } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** A headline or a section head: ExtraBold in sentence case, set tight. `book` is a book's own title, in the book face. */
export function Title({
  size = 26,
  color,
  book,
  style,
  children,
  ...text
}: TextProps & { size?: number; color?: string; book?: boolean }) {
  const colors = useColors();
  return (
    <Text
      accessibilityRole="header"
      // A headline is large already: grown to the system's largest sizes, one word no longer fits a phone.
      maxFontSizeMultiplier={1.3}
      {...text}
      style={[
        {
          fontFamily: book ? Fonts.bookTitle : Fonts.title,
          fontSize: size,
          lineHeight: Math.round(size * (book ? 1.12 : 1.04)),
          letterSpacing: size * (book ? -0.01 : -0.035),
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
    <Title size={24} style={[{ marginTop: 24, marginBottom: 10 }, style]}>
      {children}
    </Title>
  );
}
