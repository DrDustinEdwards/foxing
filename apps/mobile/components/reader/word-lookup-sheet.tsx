import { type CompanionRequest, useDictionary } from "@foxing/client";
import type { DictionarySense } from "@foxing/types";
import { useEffect, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { CompanionSheet } from "./companion-sheet";

const SENSES_SHOWN = 6;
const LICENSE_URL = "https://creativecommons.org/licenses/by-sa/4.0/";

/**
 * A tapped word: the free dictionary's entry first (Wiktionary's, with its credit), and the Plus companion
 * for "More about this word". Either answer can go to the reader's vocabulary.
 */
export function WordLookupSheet({
  visible,
  word,
  sentence,
  bookId,
  readId,
  onSaveWord,
  onClose,
}: {
  visible: boolean;
  word: string;
  sentence: string;
  bookId: string;
  readId?: string;
  onSaveWord: (w: { word: string; definition: string; contextSentence: string }) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const { data, isPending, isError } = useDictionary(visible ? word : null);
  const entry = data?.entry;
  const [more, setMore] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!visible) return;
    // oxlint-disable-next-line react/set-state-in-effect -- resets the sheet each time it opens
    setMore(false);
    setSaved(false);
  }, [visible, word]);

  const request: CompanionRequest | null = more
    ? { action: "word_lookup", bookId, readId, selection: { text: word } }
    : null;
  const save = (definition: string) => {
    setSaved(true);
    onSaveWord({ word, definition, contextSentence: sentence });
  };

  const dim = { fontFamily: Fonts.ui, fontSize: 13, lineHeight: 19, color: colors.textTertiary };
  const link = { fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.brandText };
  const senses = (list: DictionarySense[]) =>
    list.slice(0, SENSES_SHOWN).map((s, i) => (
      <Text
        key={`${s.partOfSpeech}:${s.definition}`}
        selectable
        style={{ fontFamily: Fonts.body, fontSize: 16, lineHeight: 24, color: colors.textPrimary }}
      >
        {s.partOfSpeech !== list[i - 1]?.partOfSpeech ? (
          <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 12, color: colors.textTertiary }}>
            {s.partOfSpeech}{" "}
          </Text>
        ) : null}
        {s.definition}
        {s.example ? <Text style={{ color: colors.textSecondary }}> “{s.example}”</Text> : null}
      </Text>
    ));

  return (
    <CompanionSheet
      visible={visible}
      title={`Look up “${word}”`}
      request={request}
      onClose={onClose}
      onAnswer={save}
    >
      <View style={{ gap: 10, marginBottom: 16 }} accessibilityLiveRegion="polite">
        {isPending ? <Text style={dim}>Looking up…</Text> : null}
        {isError ? (
          <Text accessibilityRole="alert" style={dim}>
            Could not look that up. Try again.
          </Text>
        ) : null}
        {data && !entry ? <Text style={dim}>No dictionary entry for “{word.trim()}”.</Text> : null}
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
                className="underline"
                onPress={() => void Linking.openURL(entry.credit.url)}
              >
                {entry.credit.source}
              </Text>
              , shortened.{" "}
              <Text
                accessibilityRole="link"
                className="underline"
                onPress={() => void Linking.openURL(LICENSE_URL)}
              >
                {entry.credit.license}
              </Text>
              .
            </Text>
            {entry.senses[0] && !saved ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => save(entry.senses[0].definition)}
                hitSlop={8}
              >
                <Text style={link}>Save to vocabulary</Text>
              </Pressable>
            ) : null}
          </>
        ) : null}
        {more ? null : (
          <Pressable accessibilityRole="button" onPress={() => setMore(true)} hitSlop={8}>
            <Text style={link}>More about this word</Text>
          </Pressable>
        )}
      </View>
    </CompanionSheet>
  );
}
