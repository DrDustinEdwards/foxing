import { keys, useDeleteWord, useVocabulary } from "@foxing/client";
import type { VocabularyWord } from "@foxing/types";
import { useLocalSearchParams } from "expo-router";
import { Check, TextAa } from "phosphor-react-native";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, ScrollView, View } from "react-native";
import { BackHeader } from "@/components/ui/back-header";
import { Button } from "@/components/ui/button";
import { CARD } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { confirmAct, Heading, Line, Problem } from "@/components/ui/form-parts";
import { usePull } from "@/components/ui/pull-scroll";
import { Screen } from "@/components/ui/screen";
import { SearchField } from "@/components/ui/search-field";
import { SectionLabel } from "@/components/ui/section-label";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { syncNow } from "@/lib/api";
import { setMastered } from "@/lib/reader-data";

export default function VocabularyScreen() {
  const colors = useColors();
  const { bookId } = useLocalSearchParams<{ bookId?: string }>();
  const query = useVocabulary();
  const pull = usePull([keys.vocabulary]);
  const [filter, setFilter] = useState("");
  const [oneBook, setOneBook] = useState(!!bookId);
  const [studying, setStudying] = useState(false);

  const words = (query.data ?? []).filter((w) => !oneBook || w.bookId === bookId);
  const shown = words.filter((w) => w.word.toLowerCase().includes(filter.trim().toLowerCase()));
  const mastered = words.filter((w) => w.mastered).length;

  if (studying) return <Flashcards words={shown} onExit={() => setStudying(false)} />;

  return (
    <Screen>
      <BackHeader title="Vocabulary">
        <Button
          label="Flashcards"
          quiet
          disabled={shown.every((w) => w.mastered)}
          onPress={() => setStudying(true)}
        />
      </BackHeader>
      <View className="px-4 mb-3" style={{ gap: 6 }}>
        <SearchField label="Search your words" value={filter} onChangeText={setFilter} />
        {words.length > 0 ? (
          <Line tone="dim" size={12}>
            {mastered} of {words.length} words mastered
          </Line>
        ) : null}
        {oneBook ? (
          <Button label="Show the words from every book" quiet onPress={() => setOneBook(false)} />
        ) : null}
      </View>
      {query.isPending ? (
        <ActivityIndicator color={colors.brandUi} style={{ marginTop: 24 }} />
      ) : !query.data ? (
        <ErrorState query={query} />
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(w) => w.id}
          renderItem={({ item }) => <Word w={item} />}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            paddingHorizontal: 16,
            paddingBottom: 32,
            gap: 12,
          }}
          refreshControl={pull}
          ListEmptyComponent={
            <EmptyState
              icon={<TextAa color={colors.textPrimary} size={28} />}
              title={words.length === 0 ? "No words yet." : "No matches."}
            />
          }
        />
      )}
    </Screen>
  );
}

const meaning = (w: VocabularyWord) => w.definition || "No definition yet.";

function Context({ w }: { w: VocabularyWord }) {
  if (!w.contextSentence) return null;
  return (
    <View className="pt-3">
      <SectionLabel style={{ marginBottom: 6 }}>Where you saw it</SectionLabel>
      <Line style={{ fontFamily: Fonts.bookItalic }}>“{w.contextSentence}”</Line>
    </View>
  );
}

function Word({ w }: { w: VocabularyWord }) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const removal = useDeleteWord();
  const remove = () =>
    confirmAct({
      title: `Remove ${w.word} from your words?`,
      body: ["It cannot be brought back."],
      action: "Remove",
      cancelLabel: "Keep it",
      destructive: true,
      // A change to the word still queued on this phone goes first: sent later, it would make the word again.
      perform: () => void syncNow().then(() => removal.run({ id: w.id })),
    });
  return (
    <View className={`${CARD} p-4`} style={{ gap: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{ gap: 6 }}
      >
        <View className="flex-row items-center justify-between" style={{ gap: 8 }}>
          <Heading size={22} style={{ flex: 1 }}>
            {w.word}
          </Heading>
          {w.mastered ? (
            <View className="flex-row items-center" style={{ gap: 2 }}>
              <Check color={colors.success} size={12} />
              <Line size={12} style={{ color: colors.success }}>
                Mastered
              </Line>
            </View>
          ) : null}
        </View>
        {w.bookTitle ? (
          <Line tone="dim" size={12} numberOfLines={1}>
            {w.bookTitle}
          </Line>
        ) : null}
        <Line size={14} style={{ fontFamily: Fonts.ui }} numberOfLines={open ? undefined : 2}>
          {meaning(w)}
        </Line>
      </Pressable>
      {open ? (
        <>
          <Context w={w} />
          <Button
            label={w.mastered ? "Unmark" : "Mark mastered"}
            quiet
            onPress={() => void setMastered(w, !w.mastered)}
          />
          <Button label="Remove" quiet disabled={removal.pending} onPress={remove} />
          <Problem error={removal.error} />
        </>
      ) : null}
    </View>
  );
}

/** The words not mastered when the cards were opened, one at a time. */
function Flashcards({ words, onExit }: { words: VocabularyWord[]; onExit: () => void }) {
  const [cards] = useState(() => words.filter((w) => !w.mastered));
  const [at, setAt] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const card = cards[at];

  function next(mastered: boolean) {
    if (mastered) void setMastered(card, mastered);
    setFlipped(false);
    setAt(at + 1);
  }

  return (
    <Screen>
      <BackHeader
        title={card ? `Word ${at + 1} of ${cards.length}` : "Flashcards"}
        onBack={onExit}
      />
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 24, gap: 24 }}
      >
        {!card ? (
          <View className="items-center" style={{ gap: 24 }}>
            <Heading size={26} style={{ textAlign: "center" }}>
              You have gone through these words.
            </Heading>
            <Button label="Back to vocabulary" onPress={onExit} />
          </View>
        ) : (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityHint={flipped ? "Shows the word alone" : "Shows what it means"}
              onPress={() => setFlipped(!flipped)}
              className={flipped ? `${CARD} p-6` : `${CARD} px-8 py-16 items-center`}
              style={{ gap: 12 }}
            >
              <Heading size={flipped ? 24 : 36}>{card.word}</Heading>
              {flipped ? (
                <>
                  <Line size={16} style={{ fontFamily: Fonts.ui, lineHeight: 24 }}>
                    {meaning(card)}
                  </Line>
                  <Context w={card} />
                </>
              ) : (
                <Line tone="dim" size={12}>
                  Tap to flip
                </Line>
              )}
            </Pressable>
            {flipped ? (
              <View className="flex-row justify-center" style={{ gap: 12 }}>
                <Button label="Keep studying" quiet onPress={() => next(false)} />
                <Button label="Mastered" onPress={() => next(true)} />
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
