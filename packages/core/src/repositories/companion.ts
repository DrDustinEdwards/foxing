import { reserveSettle } from "@dustinedwards/site-runtime/ai-caps";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { COMPANION_QUOTA } from "../config/companion";
import { type Db, inList, insertChunks } from "../db";
import {
  bookAiCache,
  bookChapters,
  books,
  chapterDigests,
  companionMessages,
  companionThreads,
  companionUsage,
} from "../schema";
import { DAY_MS } from "../time";

export type CompanionThread = typeof companionThreads.$inferSelect;
export type CompanionMessageRow = typeof companionMessages.$inferSelect;
export type BookAiCacheRow = typeof bookAiCache.$inferSelect;

export async function findThread(
  db: Db,
  userId: string,
  bookId: string,
): Promise<CompanionThread | null> {
  const rows = await db
    .select()
    .from(companionThreads)
    .where(and(eq(companionThreads.userId, userId), eq(companionThreads.bookId, bookId)))
    .orderBy(desc(companionThreads.createdAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function getThreadById(db: Db, id: string): Promise<CompanionThread | null> {
  const rows = await db.select().from(companionThreads).where(eq(companionThreads.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function getOrCreateThread(
  db: Db,
  userId: string,
  bookId: string,
  mode?: string,
): Promise<CompanionThread> {
  const existing = await findThread(db, userId, bookId);
  if (existing) return existing;
  const [row] = await db
    .insert(companionThreads)
    .values({ userId, bookId, mode: mode ?? null })
    .onConflictDoNothing()
    .returning();
  // A concurrent first message created it (unique user, book): use that thread.
  return row ?? (await findThread(db, userId, bookId))!;
}

export async function listRecentMessages(
  db: Db,
  threadId: string,
  limit = 10,
): Promise<CompanionMessageRow[]> {
  const rows = await db
    .select()
    .from(companionMessages)
    .where(eq(companionMessages.threadId, threadId))
    // Two messages saved in the same millisecond tie on created_at, and the nanoid id is
    // random, so SQLite's rowid (insertion order) breaks the tie.
    .orderBy(desc(companionMessages.createdAt), desc(sql`rowid`))
    .limit(limit);
  return rows.reverse();
}

export async function appendMessage(
  db: Db,
  threadId: string,
  role: "user" | "assistant",
  content: string,
  action?: string,
): Promise<CompanionMessageRow> {
  const [row] = await db
    .insert(companionMessages)
    .values({ threadId, role, content, action: action ?? null })
    .returning();
  return row;
}

export async function getCachedAction(
  db: Db,
  bookId: string,
  action: string,
): Promise<BookAiCacheRow | null> {
  const rows = await db
    .select()
    .from(bookAiCache)
    .where(and(eq(bookAiCache.bookId, bookId), eq(bookAiCache.action, action)))
    .limit(1);
  return rows[0] ?? null;
}

export async function listCachedActions(db: Db, bookId: string): Promise<BookAiCacheRow[]> {
  return db.select().from(bookAiCache).where(eq(bookAiCache.bookId, bookId));
}

export async function upsertCachedAction(
  db: Db,
  bookId: string,
  action: string,
  content: unknown,
  model: string,
): Promise<void> {
  await db
    .insert(bookAiCache)
    .values({ bookId, action, content, model, generatedAt: new Date() })
    .onConflictDoUpdate({
      target: [bookAiCache.bookId, bookAiCache.action],
      // New text has not been checked: what was found in the old one goes with it.
      set: {
        content,
        model,
        generatedAt: new Date(),
        checkedAt: null,
        checkFailedAt: null,
        verdict: null,
        issues: null,
        original: null,
        costMicros: null,
      },
    });
}

/**
 * Record one fact-check on the cached text. A correction (`next` a string, blank for a withheld text) replaces the
 * text and keeps the old one in `original`; `next` null leaves the text as it was.
 */
export async function saveFactCheck(
  db: Db,
  r: {
    bookId: string;
    action: string;
    verdict: string;
    issues: string[];
    original: unknown;
    next: string | null;
    costMicros: number;
    model: string;
  },
): Promise<void> {
  const now = new Date();
  await db
    .update(bookAiCache)
    .set({
      ...(r.next === null ? {} : { content: r.next, model: r.model, generatedAt: now }),
      verdict: r.verdict,
      issues: r.issues,
      original: r.original,
      costMicros: r.costMicros,
      checkedAt: now,
      checkFailedAt: null,
    })
    .where(and(eq(bookAiCache.bookId, r.bookId), eq(bookAiCache.action, r.action)));
}

/** How long a fact-check that gave up on a book's text is left alone before the daily sweep tries it again (a model outage or a reply that was cut off may well be gone by then; a text that keeps failing costs one billed attempt set per window, not per day). */
export const FACT_CHECK_RETRY_AFTER_MS = 14 * DAY_MS;

/** Catalog books with a cached text not yet checked, skipping a text the check gave up on inside the retry window. */
export async function findBooksNeedingFactCheck(
  db: Db,
  limit: number,
  only?: string[],
  now: Date = new Date(),
) {
  const retryCutoff = now.getTime() - FACT_CHECK_RETRY_AFTER_MS;
  return db
    .select()
    .from(books)
    .where(
      and(
        eq(books.sourceType, "catalog"),
        sql`EXISTS (SELECT 1 FROM book_ai_cache WHERE book_ai_cache.book_id = ${books.id} AND book_ai_cache.checked_at IS NULL AND (book_ai_cache.check_failed_at IS NULL OR book_ai_cache.check_failed_at < ${retryCutoff}))`,
        only ? inArray(books.id, only) : undefined,
      ),
    )
    .orderBy(asc(books.id))
    .limit(limit);
}

/** Record that the fact-check gave up on a book: its unchecked texts leave the daily selection until the retry window passes. A text already checked keeps its checked_at. */
export async function markFactCheckFailed(
  db: Db,
  bookId: string,
  now: Date = new Date(),
): Promise<void> {
  await db
    .update(bookAiCache)
    .set({ checkFailedAt: now })
    .where(and(eq(bookAiCache.bookId, bookId), isNull(bookAiCache.checkedAt)));
}

/** Reserve one call against the monthly quota (`cents` worst case plus one request) only while under the cost ceiling and request backstop. Check and reservation are one conditional upsert (statements are atomic), so parallel requests cannot all pass on the same count. Returns the month reserved, for settleUsage, or null when spent. */
export async function reserveUsage(
  db: Db,
  userId: string,
  cents: number,
  now: Date = new Date(),
): Promise<string | null> {
  const month = now.toISOString().slice(0, 7); // UTC, YYYY-MM
  const result = await db
    .insert(companionUsage)
    .values({ userId, month, costCents: cents, requests: 1 })
    .onConflictDoUpdate({
      target: [companionUsage.userId, companionUsage.month],
      set: {
        costCents: sql`${companionUsage.costCents} + ${cents}`,
        requests: sql`${companionUsage.requests} + 1`,
      },
      setWhere: sql`${companionUsage.costCents} < ${COMPANION_QUOTA.ceilingCents} AND ${companionUsage.requests} < ${COMPANION_QUOTA.requestBackstop}`,
    })
    .run();
  // A skipped DO UPDATE changes no row (no trigger on this table can inflate the count).
  return result.meta.changes > 0 ? month : null;
}

/** Settle a reservation to the real cost. Returns whether the reader has now used most of the month, for the one-line notice. */
export async function settleUsage(
  db: Db,
  userId: string,
  month: string,
  reservedCents: number,
  actualCents: number,
): Promise<boolean> {
  const [row] = await db
    .update(companionUsage)
    .set({ costCents: sql`max(0, ${companionUsage.costCents} + ${actualCents - reservedCents})` })
    .where(and(eq(companionUsage.userId, userId), eq(companionUsage.month, month)))
    .returning({ costCents: companionUsage.costCents });
  return (row?.costCents ?? 0) >= COMPANION_QUOTA.nearLimitCents;
}

/** The quota as site-runtime's reserveSettle; a call that throws keeps its reservation. */
export function companionQuota<T>(db: Db, userId: string, now: Date = new Date()) {
  return reserveSettle<T, string>({
    reserve: (cents) => reserveUsage(db, userId, cents, now),
    settle: async (month, reserved, actual) => {
      await settleUsage(db, userId, month, reserved, actual);
    },
  });
}

export type ChapterDigestRow = typeof chapterDigests.$inferSelect;

export async function listDigests(db: Db, chapterIds: string[]): Promise<ChapterDigestRow[]> {
  if (chapterIds.length === 0) return [];
  return db.select().from(chapterDigests).where(inList(chapterDigests.chapterId, chapterIds));
}

export async function upsertDigest(
  db: Db,
  digest: Omit<ChapterDigestRow, "createdAt">,
): Promise<void> {
  await db
    .insert(chapterDigests)
    .values(digest)
    .onConflictDoUpdate({
      target: chapterDigests.chapterId,
      set: { ...digest, createdAt: new Date() },
    });
}

/** Marks chapters as waiting on the queue: a row with no text hash, newest mark kept. A digest already made stays. */
export async function markDigestsQueued(
  db: Db,
  chapterIds: string[],
  model: string,
): Promise<void> {
  const rows = chapterIds.map((chapterId) => ({
    chapterId,
    textHash: "",
    summary: "",
    characters: [],
    model,
  }));
  for (const insert of insertChunks(rows, (some) =>
    db
      .insert(chapterDigests)
      .values(some)
      .onConflictDoUpdate({
        target: chapterDigests.chapterId,
        set: { createdAt: new Date() },
        setWhere: eq(chapterDigests.textHash, ""),
      }),
  ))
    await insert;
}

/** Switching AI off for a book removes what the model made from its text. */
export async function deleteDigestsForBook(db: Db, bookId: string): Promise<void> {
  await db
    .delete(chapterDigests)
    .where(
      inArray(
        chapterDigests.chapterId,
        db
          .select({ id: bookChapters.id })
          .from(bookChapters)
          .where(eq(bookChapters.bookId, bookId)),
      ),
    );
}

/** An answer the companion wrote for this reader; null for anyone else's, or a message the reader wrote. */
export async function answerText(
  db: Db,
  userId: string,
  messageId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ content: companionMessages.content })
    .from(companionMessages)
    .innerJoin(companionThreads, eq(companionThreads.id, companionMessages.threadId))
    .where(
      and(
        eq(companionMessages.id, messageId),
        eq(companionMessages.role, "assistant"),
        eq(companionThreads.userId, userId),
      ),
    )
    .limit(1);
  return row?.content ?? null;
}
