import { useColorScheme } from "react-native";
import { SvgXml } from "react-native-svg";
import { WORDMARK_ART } from "@/components/ui/wordmark-art";
import { Colors, useColors } from "@/constants/colors";

/**
 * Foxing's wordmark: the design system's own drawing, never typed. On the app's ground the letters follow the scheme and
 * the ears are fox; `white` is the one for the fox field, and `night` the one for a screen that is dark in both schemes. `height` is the height of its box, as tall as a line of type.
 */
export function Wordmark({
  height,
  tone = "ground",
}: {
  height: number;
  tone?: "ground" | "white" | "night";
}) {
  const scheme = useColors();
  const colors = tone === "night" ? Colors.dark : scheme;
  const dark = useColorScheme() === "dark" || tone === "night";
  const letters = tone === "white" || dark ? colors.whiteFill : colors.inkFill;
  const ears = tone === "white" ? colors.whiteFill : colors.brandUi;
  return (
    <SvgXml
      xml={WORDMARK_ART.replaceAll("@L", letters).replaceAll("@E", ears)}
      width={Math.round((height * 680) / 242)}
      height={height}
      accessibilityRole="image"
      accessibilityLabel="Foxing"
    />
  );
}
