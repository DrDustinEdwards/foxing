import { useColorScheme } from "react-native";
import palette from "./palette";

type ColorTokens = typeof palette.light;

export const Colors: { light: ColorTokens; dark: ColorTokens } = palette;

export function useColors(): ColorTokens {
  const scheme = useColorScheme();
  return scheme === "dark" ? Colors.dark : Colors.light;
}

export function highlightPalette(colors: ColorTokens) {
  return {
    amber: colors.hlAmber,
    auburn: colors.hlAuburn,
    yellow: colors.hlYellow,
    sage: colors.hlSage,
    cobalt: colors.hlCobalt,
    crimson: colors.hlCrimson,
    purple: colors.hlPurple,
  };
}

export function highlightSwatch(colors: ColorTokens, name: string | null): string {
  const palette: Record<string, string> = highlightPalette(colors);
  return (name && palette[name]) || colors.textSecondary;
}
