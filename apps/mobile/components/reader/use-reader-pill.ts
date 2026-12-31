import { useState, type RefObject } from "react";
import type { HighlightColor } from "@foxing/core/enums";
import type { PrivacyTier } from "@/components/privacy-selector";
import { decodeLocator } from "@/components/reader/readium-helpers";
import type { PassagePillState, ReaderRef, WordPillState } from "@/components/reader/reader-types";
import { haptic } from "@/lib/haptics";
import type { useReaderWrites } from "@/lib/reader-data";

// The words selected on the page (one word, or a passage) and the sheets the pill's actions open on them.
export function useReaderPill({
  writes,
  readerRef,
  readId,
}: {
  writes: ReturnType<typeof useReaderWrites>;
  readerRef: RefObject<ReaderRef | null>;
  readId: string | null;
}) {
  const [word, setWord] = useState<WordPillState | null>(null);
  const [passage, setPassage] = useState<PassagePillState | null>(null);

  const [wordSheet, setWordSheet] = useState<WordPillState | null>(null);
  const [passageSheet, setPassageSheet] = useState<PassagePillState | null>(null);
  const [commentSheet, setCommentSheet] = useState<PassagePillState | null>(null);
  // Open with these words in the box; null when it is closed.
  const [chatSeed, setChatSeed] = useState<string | null>(null);
  const [translateText, setTranslateText] = useState<string | null>(null);

  const selection = word ?? passage;

  function dismissPill() {
    setWord(null);
    setPassage(null);
  }
  function showWordPill(selected: WordPillState) {
    setWord(selected);
    setPassage(null);
    haptic.light();
  }
  function showPassagePill(selected: PassagePillState) {
    setPassage(selected);
    setWord(null);
    haptic.light();
  }

  /** An action on the selection, which the pill then lets go of. */
  const on = (act: (selected: PassagePillState) => void) => () => {
    if (selection) act(selection);
    dismissPill();
  };

  const pill = {
    onDismiss: dismissPill,
    onLookup: on(() => setWordSheet(word)),
    onAnalyze: on(setPassageSheet),
    onComment: on(setCommentSheet),
    onTranslate: on(({ text }) => setTranslateText(text)),
    onAsk: on(({ text: selected }) => {
      // The question box takes 4,000 characters, with the words around the selection.
      // A cut never leaves half of a two-unit character behind.
      const cut = (s: string) => s.slice(0, 1900).replace(/[\uD800-\uDBFF]$/, "");
      const text = word ? cut(selected) : selected.slice(0, 3900).replace(/[\uD800-\uDBFF]$/, "");
      setChatSeed(
        word
          ? `In "${cut(word.surroundingText)}", what does "${text}" mean? `
          : `About this passage: "${text}" `,
      );
    }),
    onHighlight: (color: HighlightColor, privacy: PrivacyTier) =>
      on(({ text, spot }) => {
        writes.addAnnotation({
          type: "highlight",
          locator: decodeLocator(spot) ?? null,
          quote: text,
          color,
          // "My read" is only offered when there is a read, so the two always go together.
          visibility: privacy,
          ...(privacy === "read" && readId ? { readId } : {}),
        });
        readerRef.current?.addHighlight(spot, color);
        haptic.light();
      })(),
  };

  return {
    selection,
    isWord: !!word,
    dismissPill,
    showWordPill,
    showPassagePill,
    pill,
    wordSheet,
    setWordSheet,
    passageSheet,
    setPassageSheet,
    commentSheet,
    setCommentSheet,
    chatSeed,
    setChatSeed,
    translateText,
    setTranslateText,
  };
}
