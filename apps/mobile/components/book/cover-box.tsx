import {
  Image,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
  type DimensionValue,
} from "react-native";
import { BookOpen } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { CoverRadius } from "@/constants/shape";

export function CoverBox({
  uri,
  width,
  height,
  radius = CoverRadius,
  iconSize = 20,
  title,
  imageLabel,
  style,
}: {
  uri: string | null | undefined;
  width: DimensionValue;
  /** Left out, the box keeps a cover's shape. */
  height?: number;
  radius?: number;
  iconSize?: number;
  /** Said in place of the picture when there is none; without it, a book icon. */
  title?: string;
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
          aspectRatio: height === undefined ? 2 / 3 : undefined,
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
      ) : title ? (
        <Text
          style={{
            fontFamily: Fonts.strong,
            fontSize: 14,
            color: colors.textSecondary,
            textAlign: "center",
            padding: 8,
          }}
          numberOfLines={4}
        >
          {title}
        </Text>
      ) : (
        <BookOpen color={colors.textSecondary} size={iconSize} />
      )}
    </View>
  );
}
