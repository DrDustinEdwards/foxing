// The companion's paid work off the request path: two daily jobs that put books on the queue, and the queue's consumer.
import {
  catalogHealthDomain,
  catalogRepo,
  chunked,
  companion,
  companionRepo,
  createDb,
  type Db,
} from "@foxing/core";
import { logEvent } from "@dustinedwards/site-runtime/log";
import {
  anthropicCaller,
  anthropicFactChecker,
  anthropicStructured,
} from "../app/lib/anthropic.server";

// chapterId: one chapter digest the companion route would not wait for (core companion/request.ts).
export type CacheJobMessage = { bookId: string; factCheck?: true; chapterId?: string };

/** A queue batch holds at most 100 messages (developers.cloudflare.com/queues/platform/limits). */
async function enqueue(env: Env, messages: CacheJobMessage[]) {
  for (const some of chunked(messages, 100))
    await env.COMPANION_CACHE_QUEUE.sendBatch(some.map((body) => ({ body })));
}

const CACHE_LAST_BATCH_KEY = "companion-cache:last-batch";
/** A book whose texts were given up on keeps a key here, so the daily run leaves it alone as long as a failed fact check. */
const CACHE_FAILED_PREFIX = "companion-cache:failed:";

// A consumer whose model calls all fail would leave this job "ok" and /health green: when no book of the last batch has its texts, this
// run fails and sends nothing. The next run starts afresh, so a mended key needs no one to clear anything.
export async function enqueueCompanionCache(env: Env): Promise<void> {
  const db = createDb(env.DB);
  const uncached = (options: { limit: number; only?: string[]; skip?: string[] }) =>
    catalogRepo.findBooksNeedingCache(db, companion.CACHED_ACTION_NAMES, options);
  const last = ((await env.APP_KV.get(CACHE_LAST_BATCH_KEY, "json")) as string[] | null) ?? [];
  if (
    last.length > 0 &&
    (await uncached({ limit: last.length, only: last })).length === last.length
  ) {
    await env.APP_KV.delete(CACHE_LAST_BATCH_KEY);
    throw new Error(
      `the last batch of ${last.length} books is still uncached: see companion_cache_failed, companion_not_configured and anthropic_call in the logs`,
    );
  }
  // Every page of the list: one call names 1,000 keys at most, and a book left off it is sent and billed again.
  const skip: string[] = [];
  for (let cursor: string | undefined; ; ) {
    const page = await env.APP_KV.list({ prefix: CACHE_FAILED_PREFIX, cursor });
    skip.push(...page.keys.map((key) => key.name.slice(CACHE_FAILED_PREFIX.length)));
    if (page.list_complete) break;
    cursor = page.cursor;
  }
  const books = await uncached({ limit: Number(env.COMPANION_CACHE_BATCH_SIZE) || 200, skip });
  await enqueue(
    env,
    books.map((book) => ({ bookId: book.id })),
  );
  await env.APP_KV.put(CACHE_LAST_BATCH_KEY, JSON.stringify(books.map((book) => book.id)));
}

// Daily; while KV `companion-fact-check:only` holds a JSON array of book ids only those are checked (delete it to sweep).
// A run inside FACT_CHECK_HOLD_SECONDS of the last does nothing: the queue is slow and would double-bill the same books.
const FACT_CHECK_BATCH = 1500;
const FACT_CHECK_ONLY_KEY = "companion-fact-check:only";
const FACT_CHECK_HOLD_KEY = "companion-fact-check:enqueued";
const FACT_CHECK_HOLD_SECONDS = 20 * 60 * 60;
export async function enqueueFactCheck(env: Env): Promise<void> {
  if (await env.APP_KV.get(FACT_CHECK_HOLD_KEY)) return;
  const only = await env.APP_KV.get(FACT_CHECK_ONLY_KEY, "json");
  if (only !== null && !Array.isArray(only))
    throw new Error(`KV ${FACT_CHECK_ONLY_KEY} is not a JSON array of book ids`);
  const books = await companionRepo.findBooksNeedingFactCheck(
    createDb(env.DB),
    FACT_CHECK_BATCH,
    only ?? undefined,
  );
  if (books.length === 0) return;
  // Held first: were one batch refused, the next run would bill the books already sent again.
  await env.APP_KV.put(FACT_CHECK_HOLD_KEY, new Date().toISOString(), {
    expirationTtl: FACT_CHECK_HOLD_SECONDS,
  });
  await enqueue(
    env,
    books.map((book) => ({ bookId: book.id, factCheck: true })),
  );
}

/** Marks a book the queue gave up on, so the daily run does not send and bill it again tomorrow. A chapter is asked for by its reader. */
async function markFailed(env: Env, db: Db, { bookId, factCheck, chapterId }: CacheJobMessage) {
  if (chapterId) return;
  if (factCheck) return companionRepo.markFactCheckFailed(db, bookId);
  await env.APP_KV.put(`${CACHE_FAILED_PREFIX}${bookId}`, new Date().toISOString(), {
    expirationTtl: companionRepo.FACT_CHECK_RETRY_AFTER_MS / 1000,
  });
}

/**
 * One rule for every message that failed. A rate limit is the queue outrunning the quota, not a fault, and costs nothing: it waits a
 * minute longer each attempt until the queue's own max_retries. Any other attempt is billed, so it is given up after three, and at once
 * for a reply cut off at its token limit, which would be cut off again.
 */
async function failed(env: Env, db: Db, message: Message<CacheJobMessage>, err: unknown) {
  const { bookId, factCheck, chapterId } = message.body;
  const limited = companion.failedAs(err, "rate_limited");
  const event = factCheck
    ? "companion_fact_check_failed"
    : chapterId
      ? "chapter_digest_failed"
      : "companion_cache_failed";
  logEvent(
    event,
    {
      book_id: bookId,
      chapter_id: chapterId,
      error: err,
      reply_tail: (err as { replyTail?: string }).replyTail,
    },
    { level: limited ? "warn" : "error" },
  );
  const later = { delaySeconds: 60 * message.attempts };
  if (limited || (message.attempts < 3 && !companion.failedAs(err, "truncated")))
    return message.retry(later);
  try {
    await markFailed(env, db, message.body);
    message.ack();
  } catch (error) {
    logEvent("companion_mark_failed", { book_id: bookId, error }, { level: "error" });
    message.retry(later);
  }
}

export async function queue(batch: MessageBatch<CacheJobMessage>, env: Env): Promise<void> {
  const db = createDb(env.DB);
  const caller = anthropicCaller(env);
  const checker = anthropicFactChecker(env);
  const structured = anthropicStructured(env);
  if (!caller || !checker || !structured) {
    // Nothing is lost: the daily jobs find the same books again, and a reader asks for a chapter again.
    logEvent(
      "companion_not_configured",
      { messages: batch.messages.length, missing: "ANTHROPIC_API_KEY" },
      { level: "error" },
    );
    return batch.ackAll();
  }

  for (const message of batch.messages) {
    const { bookId, chapterId, factCheck } = message.body;
    try {
      if (chapterId)
        await companion.digestQueuedChapter(db, env.MEDIA, structured, bookId, chapterId);
      else {
        const book = await catalogRepo.getBookById(db, bookId, null);
        // A book that is gone has nothing to write.
        if (book && factCheck) {
          const result = await companion.factCheckBook(db, checker, book);
          if (result) logEvent("companion_fact_checked", { ...result });
        } else if (book)
          await companion.generateCachedActionsForBook(db, caller, {
            id: book.id,
            title: book.title,
            author: book.author,
            // Template filler would only teach the model a line that describes nothing.
            description: catalogHealthDomain.isTemplateDescription(book.description)
              ? null
              : book.description,
            publicationYear: book.publicationYear,
            subjects: book.subjects,
          });
      }
      message.ack();
    } catch (err) {
      await failed(env, db, message, err);
    }
  }
}
