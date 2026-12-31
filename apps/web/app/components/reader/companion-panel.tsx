// The Ask panel's content, loaded when the panel first opens so the reader's first load stays small.
import {
  AI_CONSENT,
  type CompanionAction,
  REPORT_REASONS,
  useCompanion,
  useReport,
} from "@foxing/client";
import type { ReportReason } from "@foxing/types";
import { NativeSelect } from "capsomer/react/select-native";
import { useEffect, useRef, useState } from "react";
import { Paywall } from "~/components/paywall";
import { Swap } from "~/components/swap";
import { Status } from "~/components/ui";
import type { AskRequest } from "./reader-companion";

const RECAPS: { action: CompanionAction; label: string }[] = [
  { action: "story_so_far", label: "The story so far" },
  { action: "character_map", label: "Who's who" },
];

/** Sends one of the companion's answers to the same queue as any other report. */
function ReportAnswer({ messageId }: { messageId: string }) {
  const report = useReport();
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [reason, setReason] = useState<ReportReason>("other");
  // The form takes its button's place: `Swap` moves the focus with it, and what was done is said in a line always here.
  const body = sent ? null : !open ? (
    <button
      type="button"
      className="cap-btn"
      data-size="sm"
      data-variant="quiet"
      onClick={() => setOpen(true)}
    >
      Report this answer
    </button>
  ) : (
    <form
      className="cap-cluster"
      data-gap="2"
      aria-label="Report this answer"
      onSubmit={(e) => {
        e.preventDefault();
        void report
          .run({ targetType: "ai_answer", targetId: messageId, reason })
          .then((ok) => ok && setSent(true));
      }}
    >
      <NativeSelect
        aria-label="What is wrong?"
        value={reason}
        onChange={(e) => setReason(e.target.value as ReportReason)}
        options={REPORT_REASONS}
      />
      <button type="submit" className="cap-btn" data-size="sm" disabled={report.pending}>
        Send report
      </button>
      {report.error ? (
        <p className="cap-text" data-size="small" data-face="ui" role="alert">
          {report.error}
        </p>
      ) : null}
    </form>
  );
  return (
    <Swap step={sent ? "sent" : open}>
      <Status data-tone={undefined}>{sent ? "Thanks. We will look at it." : null}</Status>
      {body}
    </Swap>
  );
}

export default function CompanionPanel({
  bookId,
  readId,
  request,
}: {
  bookId: string;
  readId: string | undefined;
  request: AskRequest;
}) {
  const ai = useCompanion();
  const [question, setQuestion] = useState("");
  const [paywall, setPaywall] = useState(false);
  const asked = useRef("");
  const { run } = ai;
  const { action, text } = request;

  useEffect(() => {
    if (text) void run({ action, bookId, readId, selection: { text: text.slice(0, 4000) } });
  }, [run, action, text, bookId, readId]);

  const ask = () => {
    const message = question.trim();
    if (!message) return;
    // The box empties at once; a question that got no answer goes back in it, unless another was asked or is being typed.
    asked.current = message;
    setQuestion("");
    void run({
      action: "chat",
      bookId,
      readId,
      threadId: ai.threadId ?? undefined,
      message,
    }).then(
      (answer) =>
        answer === null && asked.current === message && setQuestion((now) => now || message),
    );
  };

  return (
    <div className="cap-stack" data-gap="4">
      {text ? (
        <>
          <blockquote className="cap-text" data-size="small" data-tone="dim">
            {text.length > 300 ? `${text.slice(0, 300)}...` : text}
          </blockquote>
          {action === "passage_analysis" ? (
            <div>
              <button
                type="button"
                className="cap-btn"
                data-variant="secondary"
                disabled={ai.pending}
                onClick={() =>
                  void run({
                    action: "plain_english",
                    bookId,
                    readId,
                    selection: { text: text.slice(0, 4000) },
                  })
                }
              >
                In plain English
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="cap-cluster" data-gap="2">
          {RECAPS.map((recap) => (
            <button
              key={recap.action}
              type="button"
              className="cap-btn"
              data-variant="secondary"
              disabled={ai.pending}
              onClick={() => {
                asked.current = "";
                void run({ action: recap.action, bookId, readId });
              }}
            >
              {recap.label}
            </button>
          ))}
        </div>
      )}
      <div className="cap-stack" data-gap="3">
        {/* Busy while the answer streams in, so a screen reader hears it once, whole. */}
        <div aria-live="polite" aria-busy={ai.pending && !!ai.text}>
          {ai.text ? (
            <p className="cap-text fx-companion-answer">{ai.text}</p>
          ) : ai.pending ? (
            <p className="cap-text">Thinking...</p>
          ) : null}
        </div>
        {ai.messageId && !ai.pending ? (
          <ReportAnswer key={ai.messageId} messageId={ai.messageId} />
        ) : null}
        {ai.consentRequired ? (
          <div className="cap-stack" data-gap="2">
            <p className="cap-text">{AI_CONSENT}</p>
            <button
              type="button"
              className="cap-btn"
              disabled={ai.pending}
              onClick={() =>
                // A question that waited on this and is now answered leaves the box.
                void ai
                  .consent()
                  .then(
                    (answer) =>
                      answer !== null &&
                      setQuestion((now) => (now.trim() === asked.current ? "" : now)),
                  )
              }
            >
              Agree and continue
            </button>
          </div>
        ) : ai.planRequired ? (
          <div className="cap-stack" data-gap="2">
            <p className="cap-text">The reading companion is part of Foxing Plus.</p>
            <button type="button" className="cap-btn" onClick={() => setPaywall(true)}>
              See Foxing Plus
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
          maxLength={4000}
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
