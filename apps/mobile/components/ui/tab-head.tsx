import { type ReactNode } from "react";
import { Text, View } from "react-native";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** The top of a tab: the name, what can be done from here, and the headline if the tab has one. */
export function TabHead({ headline, children }: { headline?: string; children?: ReactNode }) {
  const colors = useColors();
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 16, gap: 10 }}>
      <View
        className="flex-row flex-wrap items-center justify-between"
        style={{ minHeight: 44, columnGap: 12 }}
      >
        <Text
          maxFontSizeMultiplier={1.3}
          style={{ fontFamily: Fonts.wordmark, fontSize: 28, color: colors.textPrimary }}
        >
          Foxing
        </Text>
        <View className="flex-row items-center" style={{ gap: 14 }}>
          {children}
        </View>
      </View>
      {headline ? <Title size={68}>{headline}</Title> : null}
    </View>
  );
}
