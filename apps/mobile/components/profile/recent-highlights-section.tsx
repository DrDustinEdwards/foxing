import type * as W from "@foxing/types";
import { View, Text } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { SectionBlock } from "@/components/ui/section-label";
import { CARD } from "@/components/ui/card";

export function RecentHighlightsSection({
  highlights,
  onViewAll,
}: {
  highlights: W.MyNotesPage["notes"];
  onViewAll: () => void;
}) {
  const colors = useColors();
  return (
    <SectionBlock
      inset={0}
      title="Recent highlights"
      action={{ label: "View all", onPress: onViewAll }}
    >
      {highlights.map((h) => (
        <View key={h.id} className={`${CARD} mb-2 p-3`}>
          <Text
            style={{
              fontFamily: Fonts.body,
              fontSize: 14,
              color: colors.textPrimary,
              lineHeight: 21,
            }}
            numberOfLines={3}
          >
            “{h.quote}”
          </Text>
          {h.book ? (
            <Text
              style={{
                fontFamily: Fonts.ui,
                fontSize: 11,
                color: colors.textTertiary,
                marginTop: 6,
              }}
              numberOfLines={1}
            >
              {h.book.title}
              {h.book.author ? ` · ${h.book.author}` : ""}
            </Text>
          ) : null}
        </View>
      ))}
    </SectionBlock>
  );
}
