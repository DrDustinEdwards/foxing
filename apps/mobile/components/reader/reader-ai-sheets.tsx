import { decodeLocator } from "@/components/reader/readium-helpers";
import { CompanionChat } from "@/components/reader/companion-chat";
import { COMPANION_TOOL_TITLES, type CompanionTool } from "@/components/reader/menu-sheet";
import { CompanionSheet } from "@/components/reader/companion-sheet";
import {
  COMPANION_TEXT_MAX,
  CutLine,
  PassageAnalysisSheet,
} from "@/components/reader/passage-analysis-sheet";
import type { PassagePillState, WordPillState } from "@/components/reader/reader-types";
import { WordLookupSheet } from "@/components/reader/word-lookup-sheet";
import type { useReaderWrites } from "@/lib/reader-data";

/** The dictionary and the companion's sheets, each open while what it is about is set. */
export function ReaderAiSheets({
  bookId,
  bookTitle,
  readId,
  targetLanguage,
  writes,
  word,
  onCloseWord,
  passage,
  onClosePassage,
  chatSeed,
  onCloseChat,
  companionTool,
  onCloseTool,
  translateText,
  onCloseTranslate,
}: {
  bookId: string;
  bookTitle: string;
  /** The read the reader is in, when there is one. */
  readId?: string;
  targetLanguage: string;
  writes: ReturnType<typeof useReaderWrites>;
  word: WordPillState | null;
  onCloseWord: () => void;
  passage: PassagePillState | null;
  onClosePassage: () => void;
  chatSeed: string | null;
  onCloseChat: () => void;
  companionTool: CompanionTool | null;
  onCloseTool: () => void;
  translateText: string | null;
  onCloseTranslate: () => void;
}) {
  return (
    <>
      {word ? (
        <WordLookupSheet
          word={word.text}
          sentence={word.surroundingText}
          bookId={bookId}
          readId={readId}
          onSaveWord={writes.saveWord}
          onClose={onCloseWord}
        />
      ) : null}

      {passage ? (
        <PassageAnalysisSheet
          passage={passage.text}
          bookId={bookId}
          readId={readId}
          onSavePassage={() =>
            writes.addAnnotation({
              type: "commonplace",
              visibility: "private",
              locator: decodeLocator(passage.spot) ?? null,
              quote: passage.text,
            })
          }
          onClose={onClosePassage}
        />
      ) : null}

      {chatSeed !== null ? (
        <CompanionChat
          bookTitle={bookTitle}
          bookId={bookId}
          readId={readId}
          seedQuestion={chatSeed}
          onClose={onCloseChat}
        />
      ) : null}

      {companionTool ? (
        <CompanionSheet
          title={COMPANION_TOOL_TITLES[companionTool]}
          request={{ action: companionTool, bookId, readId }}
          onClose={onCloseTool}
        />
      ) : null}

      {translateText !== null ? (
        <CompanionSheet
          title={`Translate to ${targetLanguage}`}
          request={{
            action: "bilingual_paragraph",
            bookId,
            readId,
            selection: { text: translateText.slice(0, COMPANION_TEXT_MAX) },
            targetLanguage,
          }}
          onClose={onCloseTranslate}
        >
          <CutLine text={translateText} />
        </CompanionSheet>
      ) : null}
    </>
  );
}
