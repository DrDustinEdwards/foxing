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
    amber: colors.hlAmberT,
    auburn: colors.hlAuburnT,
    yellow: colors.hlYellowT,
    sage: colors.hlSageT,
    cobalt: colors.hlCobaltT,
    crimson: colors.hlCrimsonT,
    purple: colors.hlPurpleT,
  };
}

export function highlightSwatch(colors: ColorTokens, name: string | null): string {
  const palette: Record<string, string> = highlightPalette(colors);
  return (name && palette[name]) || colors.borderDefault;
}
