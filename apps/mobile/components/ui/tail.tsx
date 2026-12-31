import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useColors } from "@/constants/colors";

/** The white tip of the fox's tail, the brand's own shape (design system 05). Never redrawn, cropped, or turned. */
const TIP =
  "M163 82C206 62 233 25 279 25Q304 25 329 35C277 48 288 137 159 137Q202 119 214 75Q191 82 163 82Z";

export function TailTip({ width }: { width: number }) {
  const colors = useColors();
  return (
    <Svg
      width={width}
      height={Math.round((width * 126) / 188)}
      viewBox="150 18 188 126"
      accessible={false}
      importantForAccessibility="no"
    >
      <Path fill={colors.whiteFill} d={TIP} />
    </Svg>
  );
}

const RIBBON = { width: 84, height: 216, notch: 15 };

/** The tail on a fox field with room for it: a bookmark ribbon hanging from the top edge, the tip on its foot. */
export function TailBookmark() {
  const colors = useColors();
  const { width, height, notch } = RIBBON;
  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", top: 0, right: 24, width, height }}
    >
      <Svg width={width} height={height} style={{ position: "absolute" }}>
        <Path
          fill={colors.fieldDeep}
          d={`M0 0H${width}V${height}L${width / 2} ${height - notch}L0 ${height}Z`}
        />
      </Svg>
      <View
        style={{ flex: 1, alignItems: "center", justifyContent: "flex-end", paddingBottom: 25 }}
      >
        <TailTip width={Math.round(width * 0.88)} />
      </View>
    </View>
  );
}
