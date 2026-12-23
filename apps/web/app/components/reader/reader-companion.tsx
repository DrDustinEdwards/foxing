// Foxing Plus's reading companion in the web reader: a side panel that explains a selected passage or word, recalls the story so far and
// who is who, and answers questions, all from what this reader has read and nothing later.
import type { CompanionAction } from "@foxing/client";
import { lazy, Suspense, useState } from "react";
import { SidePanel } from "./reader-panels";

const CompanionPanel = lazy(() => import("./companion-panel"));

export type AskRequest = { action: CompanionAction; text?: string };

// One word is a definition; anything longer is a passage to explain.
function actionForSelection(text: string): CompanionAction {
  return /^\S+$/.test(text.trim()) ? "word_lookup" : "passage_analysis";
}

/** The Ask panel's state: `open` shows it for a request, `panel` is the element to render (null while closed). */
export function useCompanionPanel(
  bookId: string,
  readId: string | undefined,
  canvas: { bg: string; text: string },
) {
  const [request, setRequest] = useState<AskRequest | null>(null);
  // No text: the question box alone. A selection: a word is defined, a passage explained.
  const open = (text?: string) =>
    setRequest({ action: text ? actionForSelection(text) : "chat", text });
  const panel = request ? (
    <SidePanel title="Ask" onClose={() => setRequest(null)} canvas={canvas}>
      <Suspense fallback={<p className="cap-text">Opening...</p>}>
        <CompanionPanel
          key={`${request.action}:${request.text ?? ""}`}
          bookId={bookId}
          readId={readId}
          request={request}
        />
      </Suspense>
    </SidePanel>
  ) : null;
  return { open, panel };
}
