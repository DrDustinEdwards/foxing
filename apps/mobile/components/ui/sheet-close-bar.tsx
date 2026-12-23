import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { X as XIcon } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** A sheet header: a close button on the left, a title in the middle (text, or any node), balanced on the right. */
export function SheetCloseBar({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const colors = useColors();
  return (
    <View className="flex-row items-center justify-between px-3 py-2">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={onClose}
        hitSlop={10}
        className="p-2"
      >
        <XIcon color={colors.textPrimary} size={20} />
      </Pressable>
      {typeof children === "string" ? (
        <Text
          accessibilityRole="header"
          style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.textSecondary }}
        >
          {children}
        </Text>
      ) : (
        children
      )}
      <View style={{ width: 36 }} />
    </View>
  );
}
