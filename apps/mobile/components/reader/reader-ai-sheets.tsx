import { decodeLocator } from "@/components/reader/readium-helpers";
import { CompanionChat } from "@/components/reader/companion-chat";
import { COMPANION_TOOL_TITLES, type CompanionTool } from "@/components/reader/menu-sheet";
import { CompanionSheet } from "@/components/reader/companion-sheet";
import { PassageAnalysisSheet } from "@/components/reader/passage-analysis-sheet";
import type { PassagePillState, WordPillState } from "@/components/reader/reader-types";
import { WordLookupSheet } from "@/components/reader/word-lookup-sheet";
import type { useReaderWrites } from "@/lib/reader-data";

export function ReaderAiSheets({
  bookId,
  bookTitle,
  readId,
  targetLanguage,
  writes,
  wordSheet,
  onCloseWord,
  passageSheet,
  onClosePassage,
  chatOpen,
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
  wordSheet: WordPillState | null;
  onCloseWord: () => void;
  passageSheet: PassagePillState | null;
  onClosePassage: () => void;
  chatOpen: boolean;
  chatSeed: string | null;
  onCloseChat: () => void;
  companionTool: CompanionTool | null;
  onCloseTool: () => void;
  translateText: string | null;
  onCloseTranslate: () => void;
}) {
  return (
    <>
      {wordSheet ? (
        <WordLookupSheet
          visible
          word={wordSheet.word}
          sentence={wordSheet.surroundingText}
          bookId={bookId}
          readId={readId}
          onSaveWord={writes.saveWord}
          onClose={() => onCloseWord()}
        />
      ) : null}

      {passageSheet ? (
        <PassageAnalysisSheet
          visible
          passage={passageSheet.text}
          bookId={bookId}
          readId={readId}
          onSavePassage={() =>
            writes.addAnnotation({
              type: "commonplace",
              visibility: "private",
              locator: passageSheet.cfi
                ? (decodeLocator(passageSheet.cfi) as unknown as Record<string, unknown>)
                : null,
              // Without a place in the book the server takes 300 characters at most.
              quote: passageSheet.text.slice(0, passageSheet.cfi ? 4000 : 300),
            })
          }
          onClose={() => onClosePassage()}
        />
      ) : null}

      <CompanionChat
        visible={chatOpen}
        bookTitle={bookTitle}
        bookId={bookId}
        readId={readId}
        seedQuestion={chatSeed}
        onClose={onCloseChat}
      />

      <CompanionSheet
        visible={companionTool !== null}
        title={companionTool ? COMPANION_TOOL_TITLES[companionTool] : ""}
        request={
          companionTool
            ? {
                action: companionTool,
                bookId: bookId,
                readId,
              }
            : null
        }
        onClose={() => onCloseTool()}
      />

      <CompanionSheet
        visible={translateText !== null}
        title={`Translate to ${targetLanguage}`}
        request={
          translateText
            ? {
                action: "bilingual_paragraph",
                bookId: bookId,
                readId,
                selection: { text: translateText.slice(0, 4000) },
                targetLanguage: targetLanguage,
              }
            : null
        }
        onClose={() => onCloseTranslate()}
      />
    </>
  );
}
