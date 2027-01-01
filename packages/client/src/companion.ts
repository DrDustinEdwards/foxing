// POST /companion streams the answer as server-sent events, for the web reader and the phone alike. The request names a book and an
// action; the server works out the chapter, what was read and the leader's notes. Plus only (ApiError code "plus_required"), except a
// leader drafting questions. Code "ai_consent" means the reader has not yet agreed to their text going to Anthropic: show that step and
// call `consent`. Code "preparing" means earlier chapters are still being summarized: show the message and let them retry.
import type { CompanionAction, CompanionDone, CompanionRequest } from "@foxing/types";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, failedRequestMessage } from "./http";
import { useApi } from "./provider";

export type { CompanionAction, CompanionRequest };

/** What the reader agrees to before anything is sent. It names what the request carries (core companion/registry.ts). */
export const AI_CONSENT =
  "AI help is run by Anthropic. The passage you select, your questions, the last messages of the conversation, what you have read of this book, and the notes your read's leader shared on it are sent to Anthropic to write the answer. Other readers' notes never are.";

/** A reply that broke off ("companion") may be tried again; one the AI would not give ("ai_refused") says so and offers no retry. */
export function streamFailure(event: "error" | "refused", message: string): ApiError {
  return event === "refused"
    ? new ApiError(422, "ai_refused", message)
    : new ApiError(502, "companion", message);
}

export function useCompanion() {
  const api = useApi();
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // What the last finished reply said: its thread, the stored answer's id for a report (useReport, targetType "ai_answer"), and
  // nearLimit once the reader has used most of the month's AI help.
  const [done, setDone] = useState<Partial<CompanionDone>>({});
  const last = useRef<CompanionRequest | null>(null);
  const abort = useRef<AbortController | null>(null);
  const agreeing = useRef(false);
  // Closing the screen stops an answer nobody will read, and one waiting on the reader's agreement is not asked.
  useEffect(
    () => () => {
      abort.current?.abort();
      last.current = null;
    },
    [],
  );

  const run = useCallback(
    async (req: CompanionRequest): Promise<string | null> => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      last.current = req;
      setText("");
      setDone({});
      setError(null);
      setPending(true);
      let answer = "";
      // Until the "done" event, what came is only part of an answer.
      let failed: unknown = streamFailure("error", "The answer broke off. Try again.");
      try {
        await api.stream(
          "/companion",
          { ...req },
          (event, data) => {
            if (event === "delta") {
              answer += data;
              setText(answer);
            } else if (event === "error" || event === "refused") {
              failed = streamFailure(event, data);
            } else if (event === "done") {
              setDone(JSON.parse(data) as Partial<CompanionDone>);
              failed = null;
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

  /** The reader's one-time yes to sending their text to Anthropic; the request it interrupted then runs, and its answer comes back as `run`'s does. */
  const consent = useCallback(async (): Promise<string | null> => {
    // A second tap before the first is answered asks nothing.
    if (agreeing.current) return null;
    agreeing.current = true;
    setPending(true);
    try {
      await api.post("/companion/consent");
    } catch (err) {
      setError(err);
      setPending(false);
      return null;
    } finally {
      agreeing.current = false;
    }
    // A sheet closed meanwhile (reset) has nothing left to ask.
    if (last.current) return run(last.current);
    setPending(false);
    return null;
  }, [api, run]);

  const reset = useCallback(() => {
    abort.current?.abort();
    last.current = null;
    setText("");
    setDone({});
    setError(null);
    setPending(false);
  }, []);

  const planRequired = error instanceof ApiError && error.code === "plus_required";
  const consentRequired = error instanceof ApiError && error.code === "ai_consent";
  return {
    run,
    consent,
    consentRequired,
    messageId: done.messageId ?? null,
    reset,
    text,
    pending,
    error: failedRequestMessage(error),
    // "companion" is a reply that broke off, worth trying again; any other code is a refusal a retry will not change.
    errorCode: error instanceof ApiError ? error.code : null,
    planRequired,
    threadId: done.threadId ?? null,
    nearLimit: !!done.nearLimit,
  };
}
