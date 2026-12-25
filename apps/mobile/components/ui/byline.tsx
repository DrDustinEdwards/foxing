import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** Who wrote it and when, over a post, a note or a comment. */
export function Byline({
  name,
  meta,
  onPressName,
  action,
}: {
  name: string;
  meta: string;
  onPressName?: () => void;
  /** Sits at the end of the line. */
  action?: ReactNode;
}) {
  const colors = useColors();
  return (
    <View className="flex-row items-center" style={{ marginBottom: 2 }}>
      <Text
        accessibilityRole={onPressName ? "link" : undefined}
        onPress={onPressName}
        style={{
          fontFamily: Fonts.uiMedium,
          fontSize: 13,
          color: colors.textPrimary,
          marginRight: 6,
          flexShrink: 1,
        }}
        numberOfLines={1}
      >
        {name}
      </Text>
      <Text
        numberOfLines={1}
        style={{ flex: 1, fontFamily: Fonts.ui, fontSize: 12, color: colors.textSecondary }}
      >
        {meta}
      </Text>
      {action}
    </View>
  );
}
