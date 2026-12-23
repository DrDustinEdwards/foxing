import { toCsv } from "@dustinedwards/site-runtime/csv";
import { failedRequestMessage, useVocabulary } from "@foxing/client";
import { translateLanguageValues } from "@foxing/core/enums";
import type { ReaderPrefs } from "@/lib/reader-settings";
import { useState } from "react";
import { View } from "react-native";
import { Button } from "@/components/ui/button";
import { Line } from "@/components/ui/form-parts";
import { Pill } from "@/components/ui/pill";
import { SectionBlock } from "@/components/ui/section-label";
import { sharePrivateFile } from "@/lib/share-file";

export function LanguageTab({
  prefs,
  onChange,
  bookId,
}: {
  prefs: ReaderPrefs;
  onChange: (some: Partial<ReaderPrefs>) => void;
  bookId: string;
}) {
  const vocabulary = useVocabulary();
  const words = (vocabulary.data ?? []).filter((w) => w.bookId === bookId);
  const [failed, setFailed] = useState(false);

  async function exportAnki() {
    setFailed(false);
    try {
      await sharePrivateFile("vocabulary.csv", "text/csv", "Your vocabulary", async () =>
        toCsv(
          ["Front", "Back"],
          words.map((w) => [
            w.word,
            `${w.definition}${w.contextSentence ? `\n\n${w.contextSentence}` : ""}`,
          ]),
        ),
      );
    } catch {
      setFailed(true);
    }
  }

  return (
    <>
      <SectionBlock title="Translate into" inset={0}>
        <View className="flex-row flex-wrap gap-2">
          {translateLanguageValues.map((language) => (
            <Pill
              key={language}
              label={language}
              active={language === prefs.targetLanguage}
              onPress={() => onChange({ targetLanguage: language })}
            />
          ))}
        </View>
      </SectionBlock>
      <SectionBlock title="Vocabulary" inset={0} style={{ gap: 8 }}>
        {vocabulary.isError ? (
          <>
            <Line tone="crit">{failedRequestMessage(vocabulary.error)}</Line>
            <Button quiet label="Try again" onPress={() => void vocabulary.refetch()} />
          </>
        ) : vocabulary.data && words.length === 0 ? (
          <Line tone="dim">No words saved from this book yet.</Line>
        ) : (
          <Button
            quiet
            label="Export to Anki (CSV)"
            disabled={vocabulary.isPending}
            onPress={() => void exportAnki()}
          />
        )}
        {failed ? <Line tone="crit">Could not export your words. Try again.</Line> : null}
      </SectionBlock>
    </>
  );
}
