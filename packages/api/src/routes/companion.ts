// The server assembles ALL context; the client sends only { action, bookId, readId?, forChapterId?, threadId?, message?, selection?,
// targetLanguage? }, never a prompt, a chapter or a place (what the adversarial eval checks). What the reader has read comes from
// their own records through the gate (core companion/request.ts). Plus only, except a leader drafting questions for their own read;
// quota-gated by estimated cost. Streams via SSE.
import { logEvent } from "@dustinedwards/site-runtime/log";
import { checkProse } from "@dustinedwards/site-runtime/prose";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { catalogRepo, companion, companionInput, companionRepo, profilesRepo } from "@foxing/core";
import { AppError, errors } from "../error";
import { parseJson, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

export const companionRoutes = new Hono<Env>();

companionRoutes.post("/companion", rateLimit("companion"), async (c) => {
  const session = requireSession(c);
  const profile = c.get("profile");
  const input = await parseJson(c, companionInput);

  const action = companion.getCompanionAction(input.action);
  if (action?.tier !== "plus") throw errors.notFound("Unknown action.");
  if (profile?.subscriptionTier !== "plus" && input.action !== "discussion_starter") {
    throw errors.planRequired();
  }
  // The stores' rule, and ours: nothing of a reader's goes to the model until they have agreed to it once.
  if (!profile?.aiConsentAt) {
    throw new AppError(
      403,
      "ai_consent",
      "Agree to send your text to Anthropic before using AI help.",
    );
  }

  const db = c.get("db");

  const book = await catalogRepo.getBookById(db, input.bookId, session.id);
  if (!book) throw errors.notFound("Book not found.");

  const structured = c.get("structuredCompanion");
  const queue = c.env.COMPANION_CACHE_QUEUE;
  if (!structured || !c.env.MEDIA || !queue)
    throw errors.serviceUnavailable("AI help is not set up.");
  // Refuses the whole request, selected text included, for a book this reader may not open or that does not allow AI.
  const reading = await companion.readingFor(
    db,
    {
      bucket: c.env.MEDIA,
      caller: structured,
      enqueue: async (chapterIds) => {
        // A queue batch holds at most 100 messages.
        for (let i = 0; i < chapterIds.length; i += 100) {
          await queue.sendBatch(
            chapterIds
              .slice(i, i + 100)
              .map((chapterId) => ({ body: { bookId: book.id, chapterId } })),
          );
        }
      },
    },
    { userId: session.id, book, ...input },
  );

  const thread = input.threadId
    ? await companionRepo.getThreadById(db, input.threadId)
    : await companionRepo.getOrCreateThread(db, session.id, input.bookId, input.action);
  if (!thread || thread.userId !== session.id || thread.bookId !== input.bookId)
    throw errors.notFound("Thread not found.");

  const cachedDescription = await companionRepo.getCachedAction(
    db,
    input.bookId,
    "book_description",
  );
  const recent = await companionRepo.listRecentMessages(db, thread.id, 10);
  // The API takes a conversation that opens with the reader, and older threads can open with an answer.
  const opening = recent.findIndex((m) => m.role === "user");

  const ctx = {
    action: input.action,
    book: {
      id: book.id,
      title: book.title,
      author: book.author,
      description:
        (typeof cachedDescription?.content === "string" ? cachedDescription.content : null) ??
        book.description,
      publicationYear: book.publicationYear,
      subjects: book.subjects,
    },
    reading,
    selection: input.selection ?? null,
    message: input.message ?? null,
    targetLanguage: input.targetLanguage ?? null,
    history: (opening < 0 ? [] : recent.slice(opening)).map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    })),
  };

  const { userContent } = action.buildContext(ctx);
  const model = companion.resolveModel(action.role);
  const system = action.systemPrompt(ctx);
  const maxTokens = companion.MAX_OUTPUT_TOKENS[action.role];

  // Quota: reserve this call's worst case before the model is called, in one statement that also checks the cap, so
  // parallel requests cannot all pass on the same count. It is settled to the real cost once the reply is whole; a
  // reply that fails or is canceled keeps the reservation, since the model may have been billed for it.
  const inputChars =
    system.length + userContent.length + ctx.history.reduce((n, m) => n + m.content.length, 0);
  const reserved = companion.reserveCents(action.role, inputChars, maxTokens);
  const quotaMonth = await companionRepo.reserveUsage(db, session.id, reserved);
  if (!quotaMonth) throw errors.quotaExceeded(companion.quotaResetsAt());

  const streamCompanion = c.get("streamCompanion");

  return streamSSE(c, async (stream) => {
    let assistantText = "";
    let usage = companion.emptyUsage();

    try {
      for await (const event of streamCompanion({
        model,
        system,
        messages: [...ctx.history, { role: "user", content: userContent }],
        maxTokens,
        feature: `companion:${input.action}`,
        cache: true,
      })) {
        if (event.type === "text") {
          assistantText += event.delta;
          await stream.writeSSE({ event: "delta", data: event.delta });
        } else {
          usage = event.usage;
        }
      }

      const costCents = companion.estimateCostCents(action.role, usage);
      const nearLimit = await companionRepo.settleUsage(
        db,
        session.id,
        quotaMonth,
        reserved,
        costCents,
      );

      // The prose check (W1). The reply streams, so this runs once it is whole: it records which checks a
      // reply tripped (never the text or the reader) for the flagged replies to be counted and acted on.
      const flagged = checkProse(assistantText).filter(
        (i) => i.severity === "high" || i.severity === "critical",
      );
      if (flagged.length) {
        logEvent(
          "companion_prose_flagged",
          { action: input.action, checks: flagged.map((i) => i.check) },
          { level: "warn" },
        );
      }

      // What was asked is saved with its answer, so a reply that broke off leaves nothing behind for a second try to repeat.
      await companionRepo.appendMessage(db, thread.id, "user", userContent, input.action);
      const answer = await companionRepo.appendMessage(
        db,
        thread.id,
        "assistant",
        assistantText,
        input.action,
      );

      await stream.writeSSE({
        event: "done",
        data: JSON.stringify({ threadId: thread.id, messageId: answer.id, nearLimit }),
      });
    } catch (err) {
      // The model declining is an answer of a kind: the reader is told so, and that asking again will not change it.
      const refused = companion.failedAs(err, "refusal");
      await stream.writeSSE(
        refused
          ? {
              event: "refused",
              data: "The AI would not answer that. Try another passage or question.",
            }
          : { event: "error", data: "The companion could not complete that request." },
      );
      logEvent(
        refused ? "companion_refused" : "companion_stream_failed",
        { action: input.action, ...(refused ? {} : { error: err }) },
        { level: refused ? "warn" : "error" },
      );
    }
  });
});

// The one-time permission step the Ask panel shows before the first request.
companionRoutes.post("/companion/consent", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  await profilesRepo.recordAiConsent(c.get("db"), session.id);
  return c.json({ ok: true });
});
