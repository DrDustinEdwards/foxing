import { useDictionary } from "@foxing/client";
import type { DictionarySense } from "@foxing/types";
import { useState } from "react";
import { Linking, Text, View } from "react-native";
import { Button } from "@/components/ui/button";
import { Line } from "@/components/ui/form-parts";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { CompanionSheet } from "./companion-sheet";

const SENSES_SHOWN = 6;

/**
 * A tapped word: the free dictionary's entry first (Wiktionary's, with its credit), and the Plus companion
 * for "More about this word". Either answer can go to the reader's vocabulary.
 */
export function WordLookupSheet({
  word,
  sentence,
  bookId,
  readId,
  onSaveWord,
  onClose,
}: {
  word: string;
  sentence: string;
  bookId: string;
  readId?: string;
  onSaveWord: (w: { word: string; definition: string; contextSentence: string }) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const dictionary = useDictionary(word);
  const entry = dictionary.data?.entry;
  const [more, setMore] = useState(false);
  const [saved, setSaved] = useState(false);
  // One word is saved once, with whichever meaning the reader chose.
  const save = (definition: string) =>
    saved ? (
      <Line tone="dim" accessibilityLiveRegion="polite">
        Saved to your vocabulary.
      </Line>
    ) : (
      <Button
        quiet
        label="Save to vocabulary"
        onPress={() => {
          setSaved(true);
          onSaveWord({ word, definition, contextSentence: sentence });
        }}
      />
    );

  const dim = { fontFamily: Fonts.ui, fontSize: 13, lineHeight: 19, color: colors.textSecondary };
  const link = { fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.brandText };
  const senses = (list: DictionarySense[]) =>
    list.slice(0, SENSES_SHOWN).map((s, i) => (
      <Text
        key={`${s.partOfSpeech}:${s.definition}`}
        selectable
        style={{ fontFamily: Fonts.ui, fontSize: 16, lineHeight: 24, color: colors.textPrimary }}
      >
        {s.partOfSpeech !== list[i - 1]?.partOfSpeech ? (
          <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 12, color: colors.textSecondary }}>
            {s.partOfSpeech}{" "}
          </Text>
        ) : null}
        {s.definition}
        {s.example ? <Text style={{ color: colors.textSecondary }}> “{s.example}”</Text> : null}
      </Text>
    ));

  return (
    <CompanionSheet
      title={`Look up “${word}”`}
      request={more ? { action: "word_lookup", bookId, readId, selection: { text: word } } : null}
      onClose={onClose}
      under={save}
    >
      <View style={{ gap: 10, marginBottom: 16 }} accessibilityLiveRegion="polite">
        {dictionary.isPending ? <Text style={dim}>Looking up…</Text> : null}
        {dictionary.isError ? (
          <>
            <Line tone="crit">Could not look that up.</Line>
            <Button quiet label="Try again" onPress={() => void dictionary.refetch()} />
          </>
        ) : null}
        {dictionary.data && !entry ? (
          <Text style={dim}>No dictionary entry for “{word}”.</Text>
        ) : null}
        {entry ? (
          <>
            {senses(entry.senses)}
            {entry.related.map((other) => (
              <View key={other.word} style={{ gap: 6 }}>
                <Text
                  accessibilityRole="link"
                  onPress={() => void Linking.openURL(other.url)}
                  style={link}
                >
                  {other.word}
                </Text>
                {senses(other.senses)}
              </View>
            ))}
            <Text style={dim}>
              From{" "}
              <Text
                accessibilityRole="link"
                style={{ textDecorationLine: "underline" }}
                onPress={() => void Linking.openURL(entry.credit.url)}
              >
                {entry.credit.source}
              </Text>
              , shortened.{" "}
              <Text
                accessibilityRole="link"
                style={{ textDecorationLine: "underline" }}
                onPress={() => void Linking.openURL(entry.credit.licenseUrl)}
              >
                {entry.credit.license}
              </Text>
              .
            </Text>
            {entry.senses[0] && !more ? save(entry.senses[0].definition) : null}
          </>
        ) : null}
        {more ? null : <Button quiet label="More about this word" onPress={() => setMore(true)} />}
      </View>
    </CompanionSheet>
  );
}
