import type { CompanionRequest } from "@foxing/client";
import { CompanionSheet } from "./companion-sheet";

export function WordLookupSheet({
  visible,
  word,
  sentence,
  bookId,
  onSaveWord,
  onClose,
}: {
  visible: boolean;
  word: string;
  sentence: string;
  bookId: string;
  onSaveWord: (w: { word: string; definition: string; contextSentence: string }) => void;
  onClose: () => void;
}) {
  const request: CompanionRequest = {
    action: "word_lookup",
    bookId,
    selection: { text: word },
  };

  return (
    <CompanionSheet
      visible={visible}
      title={`Look up “${word}”`}
      request={request}
      onClose={onClose}
      onAnswer={(definition) => onSaveWord({ word, definition, contextSentence: sentence })}
    />
  );
}
