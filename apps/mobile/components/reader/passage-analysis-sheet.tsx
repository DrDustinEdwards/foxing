import { BookmarkSimple } from "phosphor-react-native";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { CompanionSheet } from "./companion-sheet";

export function PassageAnalysisSheet({
  visible,
  passage,
  bookId,
  readId,
  onSavePassage,
  onClose,
}: {
  visible: boolean;
  passage: string;
  bookId: string;
  readId?: string;
  onSavePassage: () => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!visible) return;
    // oxlint-disable-next-line react/set-state-in-effect -- resets the sheet each time it opens
    setSaved(false);
  }, [visible, passage]);

  return (
    <CompanionSheet
      visible={visible}
      title="Analyze"
      request={{
        action: "passage_analysis",
        bookId,
        readId,
        selection: { text: passage.slice(0, 4000) },
      }}
      onClose={onClose}
    >
      <Text
        numberOfLines={4}
        style={{
          fontFamily: Fonts.body,
          fontStyle: "italic",
          fontSize: 14,
          color: colors.textSecondary,
          marginBottom: 12,
        }}
      >
        “{passage}”
      </Text>
      <View className="flex-row" style={{ marginBottom: 14 }}>
        <Pressable
          onPress={() => {
            if (saved) return;
            onSavePassage();
            setSaved(true);
          }}
          accessibilityRole="button"
          className="flex-row items-center"
          style={{ gap: 6 }}
        >
          <BookmarkSimple color={colors.brandText} size={16} weight={saved ? "fill" : "regular"} />
          <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.brandText }}>
            {saved ? "Saved to your commonplace book" : "Save passage"}
          </Text>
        </Pressable>
      </View>
    </CompanionSheet>
  );
}
