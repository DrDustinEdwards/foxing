// POST /companion streams the answer as server-sent events. Plus only: a free reader gets ApiError code "plus_required".
import { useCallback, useRef, useState } from "react";
import { ApiError, failedRequestMessage } from "./http";
import { useApi } from "./provider";

export type CompanionAction =
  | "word_lookup"
  | "passage_analysis"
  | "chat"
  | "word_aspect"
  | "language_difficulty"
  | "deep_dive"
  | "semantic_search"
  | "discussion_starter"
  | "word_wise"
  | "character_map"
  | "chapter_feature"
  | "bilingual_paragraph"
  | "recommendations"
  | "reading_personality"
  | "book_insight";

export interface CompanionRequest {
  action: CompanionAction;
  bookId: string;
  threadId?: string;
  message?: string;
  selection?: { text: string; chapter?: string | null; locator?: unknown };
  chapter?: string;
  targetLanguage?: string;
}

export function useCompanion() {
  const api = useApi();
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  // Set once a reply says the reader has used most of the month's AI help (the server's nearLimit).
  const [nearLimit, setNearLimit] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const run = useCallback(
    async (req: CompanionRequest): Promise<string | null> => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setText("");
      setError(null);
      setPending(true);
      let answer = "";
      let failed: unknown = null;
      try {
        await api.stream(
          "/companion",
          { ...req },
          (event, data) => {
            if (event === "delta") {
              answer += data;
              setText(answer);
            } else if (event === "error") {
              failed = new ApiError(502, "companion", data);
            } else if (event === "done") {
              const done = JSON.parse(data) as { threadId?: string; nearLimit?: boolean };
              if (done.threadId) setThreadId(done.threadId);
              if (done.nearLimit) setNearLimit(true);
            }
          },
          controller.signal,
        );
      } catch (err) {
        if (controller.signal.aborted) return null;
        failed = err;
      } finally {
        if (abort.current === controller) setPending(false);
      }
      if (failed) {
        setError(failed);
        return null;
      }
      return answer;
    },
    [api],
  );

  const reset = useCallback(() => {
    abort.current?.abort();
    setText("");
    setError(null);
    setPending(false);
    setThreadId(null);
    setNearLimit(false);
  }, []);

  const planRequired = error instanceof ApiError && error.code === "plus_required";
  return {
    run,
    reset,
    text,
    pending,
    error: failedRequestMessage(error),
    planRequired,
    threadId,
    nearLimit,
  };
}
