// POST /companion streams the answer as server-sent events, for the web reader and the phone alike. The request names a book and an
// action; the server works out the chapter, what was read and the leader's notes. Plus only (ApiError code "plus_required"), except a
// leader drafting questions. Code "ai_consent" means the reader has not yet agreed to their text going to Anthropic: show that step and
// call `consent`. Code "preparing" means earlier chapters are still being summarized: show the message and let them retry.
import type { CompanionAction, CompanionDone, CompanionRequest } from "@foxing/types";
import { useCallback, useRef, useState } from "react";
import { ApiError, failedRequestMessage } from "./http";
import { useApi } from "./provider";

export type { CompanionAction, CompanionRequest };

export function useCompanion() {
  const api = useApi();
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  // The stored answer's id, for a report (useReport, targetType "ai_answer").
  const [messageId, setMessageId] = useState<string | null>(null);
  const last = useRef<CompanionRequest | null>(null);
  // Set once a reply says the reader has used most of the month's AI help (the server's nearLimit).
  const [nearLimit, setNearLimit] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const run = useCallback(
    async (req: CompanionRequest): Promise<string | null> => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      last.current = req;
      setText("");
      setMessageId(null);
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
              const done = JSON.parse(data) as Partial<CompanionDone>;
              if (done.threadId) setThreadId(done.threadId);
              if (done.messageId) setMessageId(done.messageId);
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

  /** The reader's one-time yes to sending their text to Anthropic; the request it interrupted then runs. */
  const consent = useCallback(async () => {
    try {
      await api.post("/companion/consent");
    } catch (err) {
      setError(err);
      return;
    }
    if (last.current) await run(last.current);
  }, [api, run]);

  const reset = useCallback(() => {
    abort.current?.abort();
    setText("");
    setMessageId(null);
    setError(null);
    setPending(false);
    setThreadId(null);
    setNearLimit(false);
  }, []);

  const planRequired = error instanceof ApiError && error.code === "plus_required";
  const consentRequired = error instanceof ApiError && error.code === "ai_consent";
  return {
    run,
    consent,
    consentRequired,
    messageId,
    reset,
    text,
    pending,
    error: failedRequestMessage(error),
    // "companion" is a reply that broke off, worth trying again; any other code is a refusal a retry will not change.
    errorCode: error instanceof ApiError ? error.code : null,
    planRequired,
    threadId,
    nearLimit,
  };
}
