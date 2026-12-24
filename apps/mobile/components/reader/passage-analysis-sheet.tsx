import { useState } from "react";
import { Text, View } from "react-native";
import { Button } from "@/components/ui/button";
import { Line } from "@/components/ui/form-parts";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { CompanionSheet } from "./companion-sheet";

/** The most of a selection the companion is sent (the server's own limit). */
export const COMPANION_TEXT_MAX = 4000;

/** Says so when a selection is longer than what is sent. */
export function CutLine({ text }: { text: string }) {
  return text.length > COMPANION_TEXT_MAX ? (
    <Line tone="dim" style={{ marginBottom: 12 }}>
      {`Only the first ${COMPANION_TEXT_MAX.toLocaleString("en-US")} characters are used.`}
    </Line>
  ) : null;
}

export function PassageAnalysisSheet({
  passage,
  bookId,
  readId,
  onSavePassage,
  onClose,
}: {
  passage: string;
  bookId: string;
  readId?: string;
  onSavePassage: () => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const [saved, setSaved] = useState(false);
  const [plain, setPlain] = useState(false);

  return (
    <CompanionSheet
      title={plain ? "In plain English" : "Analyze"}
      request={{
        action: plain ? "plain_english" : "passage_analysis",
        bookId,
        readId,
        selection: { text: passage.slice(0, COMPANION_TEXT_MAX) },
      }}
      onClose={onClose}
    >
      <Text
        numberOfLines={4}
        style={{
          fontFamily: Fonts.bookItalic,
          fontSize: 14,
          color: colors.textSecondary,
          marginBottom: 12,
        }}
      >
        “{passage}”
      </Text>
      <CutLine text={passage} />
      <View className="flex-row flex-wrap" style={{ marginBottom: 14, gap: 10 }}>
        <Button
          quiet
          label={saved ? "Saved to your commonplace book" : "Save passage"}
          disabled={saved}
          onPress={() => {
            onSavePassage();
            setSaved(true);
          }}
        />
        <Button
          quiet
          label={plain ? "Analyze" : "In plain English"}
          onPress={() => setPlain(!plain)}
        />
      </View>
    </CompanionSheet>
  );
}
