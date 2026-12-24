// Rows in one card, with a hairline between them.
import type { ReactNode } from "react";
import { Pressable, type PressableProps, StyleSheet, View } from "react-native";
import { CARD } from "@/components/ui/card";
import { useColors } from "@/constants/colors";

export function CardRows({ children }: { children: ReactNode }) {
  return <View className={`${CARD} overflow-hidden`}>{children}</View>;
}

/** One row: pressable when it is given somewhere to go. */
export function CardRow({
  first,
  children,
  ...press
}: { first: boolean; children: ReactNode } & Omit<PressableProps, "children">) {
  const colors = useColors();
  // The divider starts where the words do.
  const row = (
    <View
      className="flex-row items-center"
      style={{
        minHeight: 56,
        paddingVertical: 8,
        gap: 12,
        borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
        borderTopColor: colors.bgSunken,
      }}
    >
      {children}
    </View>
  );
  return press.onPress ? (
    <Pressable {...press} className="px-4">
      {row}
    </Pressable>
  ) : (
    <View className="px-4">{row}</View>
  );
}
