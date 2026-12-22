// Foxing Plus's reading companion in the web reader: a side panel that explains a selected passage or word and answers questions about the book.
import { useCompanion, type CompanionAction } from "@foxing/client";
import { useEffect, useState } from "react";
import { SidePanel } from "./reader-panels";
import { Paywall } from "~/components/paywall";

export type AskRequest = { action: CompanionAction; text?: string };

// One word is a definition; anything longer is a passage to explain.
function actionForSelection(text: string): CompanionAction {
  return /^\S+$/.test(text.trim()) ? "word_lookup" : "passage_analysis";
}

function CompanionPanel({
  bookId,
  chapter,
  request,
}: {
  bookId: string;
  chapter: string;
  request: AskRequest;
}) {
  const ai = useCompanion();
  const [question, setQuestion] = useState("");
  const [paywall, setPaywall] = useState(false);
  const { run } = ai;
  const { action, text } = request;

  useEffect(() => {
    if (text) void run({ action, bookId, selection: { text: text.slice(0, 4000), chapter } });
  }, [run, action, text, bookId, chapter]);

  const ask = () => {
    const message = question.trim();
    if (!message) return;
    setQuestion("");
    void run({ action: "chat", bookId, threadId: ai.threadId ?? undefined, message, chapter });
  };

  return (
    <div className="cap-stack" data-gap="4">
      {text ? (
        <blockquote className="cap-text" data-size="small" data-tone="dim">
          {text.length > 300 ? `${text.slice(0, 300)}…` : text}
        </blockquote>
      ) : null}
      <div className="cap-stack" data-gap="3" aria-live="polite">
        {ai.text ? <p className="cap-text">{ai.text}</p> : null}
        {ai.pending && !ai.text ? <p className="cap-text">Thinking…</p> : null}
        {ai.planRequired ? (
          <div className="cap-stack" data-gap="2">
            <p className="cap-text">The reading companion is part of Foxing Plus.</p>
            <button type="button" className="cap-btn" onClick={() => setPaywall(true)}>
              Try Plus free for 7 days
            </button>
          </div>
        ) : ai.error ? (
          <p className="cap-text" role="alert">
            {ai.error}
          </p>
        ) : null}
        {ai.nearLimit ? (
          <p className="cap-text" data-size="small" data-tone="dim">
            You've used most of this month's AI help.
          </p>
        ) : null}
      </div>
      <form
        className="cap-stack"
        data-gap="2"
        onSubmit={(e) => {
          e.preventDefault();
          ask();
        }}
      >
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about this book"
          aria-label="Ask about this book"
          className="cap-input fx-reader-note"
        />
        <button type="submit" className="cap-btn" disabled={ai.pending || !question.trim()}>
          Ask
        </button>
      </form>
      <Paywall open={paywall} onClose={() => setPaywall(false)} />
    </div>
  );
}

/** The Ask panel's state: `open` shows it for a request, `panel` is the element to render (null while closed). */
export function useCompanionPanel(
  bookId: string,
  chapter: string,
  canvas: { bg: string; text: string },
) {
  const [request, setRequest] = useState<AskRequest | null>(null);
  // No text: the question box alone. A selection: a word is defined, a passage explained.
  const open = (text?: string) =>
    setRequest({ action: text ? actionForSelection(text) : "chat", text });
  const panel = request ? (
    <SidePanel title="Ask" onClose={() => setRequest(null)} canvas={canvas}>
      <CompanionPanel
        key={`${request.action}:${request.text ?? ""}`}
        bookId={bookId}
        chapter={chapter}
        request={request}
      />
    </SidePanel>
  ) : null;
  return { open, panel };
}
