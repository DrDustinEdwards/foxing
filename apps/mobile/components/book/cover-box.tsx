import { Image, View, type StyleProp, type ViewStyle } from "react-native";
import { BookOpen } from "phosphor-react-native";
import { useColors } from "@/constants/colors";

export function CoverBox({
  uri,
  width,
  height,
  radius = 6,
  iconSize = 20,
  imageLabel,
  style,
}: {
  uri: string | null | undefined;
  width: number;
  height: number;
  radius?: number;
  iconSize?: number;
  imageLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  return (
    <View
      style={[
        {
          width,
          height,
          borderRadius: radius,
          overflow: "hidden",
          backgroundColor: colors.bgSunken,
          alignItems: "center",
          justifyContent: "center",
        },
        style,
      ]}
    >
      {uri ? (
        <Image
          source={{ uri }}
          style={{ width: "100%", height: "100%" }}
          {...(imageLabel ? { accessibilityRole: "image", accessibilityLabel: imageLabel } : {})}
        />
      ) : (
        <BookOpen color={colors.textTertiary} size={iconSize} />
      )}
    </View>
  );
}
