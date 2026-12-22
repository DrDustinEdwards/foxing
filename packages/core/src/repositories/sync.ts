// Sync executors: one adapter per single-owner resource. The pure conflict decision is domain/sync.ts (resolveSyncOp); this file only executes
// it against D1, scoped to the session user (payload.user_id never trusted).
import { toDate } from "@dustinedwards/site-runtime/time";
import { and, asc, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Db } from "../db";
import type { UserBookStatus } from "../enums";
import { normalizeText } from "../domain/text";
import { isAllowed } from "../domain/word-filter";
import { recomputeBookRating } from "./diary";
import { getUserBook, recordReadThrough, removeFromLibrary, statusTimestamp } from "./library";
import {
  annotations,
  diaryEntries,
  readingSessions,
  syncChanges,
  userBooks,
  vocabulary,
} from "../schema";
import type { SyncOp } from "../validators/sync";

/** The listed keys the op's payload carries, plus the op's timestamp as `updatedAt`. */
function changedFields(op: SyncOp, keys: string[]): Record<string, unknown> {
  const p = (op.payload ?? {}) as Record<string, unknown>;
  const set: Record<string, unknown> = { updatedAt: new Date(op.clientTs) };
  for (const k of keys) if (k in p) set[k] = p[k];
  return set;
}

export type Existing = { updatedAt: number } | null;

export type SyncAdapter = {
  appendOnly?: boolean;
  probe(db: Db, userId: string, op: SyncOp): Promise<Existing>;
  insert(db: Db, userId: string, op: SyncOp): Promise<void>;
  update(db: Db, userId: string, op: SyncOp): Promise<void>;
  remove(db: Db, userId: string, op: SyncOp): Promise<void>;
  /** Every row the user has, for a device pulling from scratch. */
  listAll(db: Db, userId: string): Promise<unknown[]>;
  /** The rows still there for these keys (the key is the log's row_id: the row id, or a user_book's book id). */
  byKeys(db: Db, userId: string, keys: string[]): Promise<unknown[]>;
  keyOf(row: Record<string, unknown>): string;
};

/**
 * A queued note or review is never dropped: "private" when the word filter would refuse the row as shared, to write in
 * place of its visibility. A queued update may carry the visibility without the text, so the stored row fills the gaps.
 */
async function keptPrivate(
  db: Db,
  table: typeof annotations | typeof diaryEntries,
  text: SQLiteColumn,
  userId: string,
  op: SyncOp,
): Promise<{ visibility?: "private" }> {
  const p = (op.payload ?? {}) as Record<string, unknown>;
  const [stored] = await db
    .select({ text, visibility: table.visibility })
    .from(table)
    .where(and(eq(table.id, op.id), eq(table.userId, userId)))
    .limit(1);
  const visibility = p.visibility ?? stored?.visibility ?? "private";
  const written = text.name in p ? p[text.name] : stored?.text;
  return visibility !== "private" && !isAllowed(written as string | null)
    ? { visibility: "private" }
    : {};
}

const annotationAdapter: SyncAdapter = {
  async probe(db, userId, op) {
    const [row] = await db
      .select({ updatedAt: annotations.updatedAt })
      .from(annotations)
      .where(and(eq(annotations.id, op.id), eq(annotations.userId, userId)))
      .limit(1);
    return row ? { updatedAt: row.updatedAt?.getTime() ?? 0 } : null;
  },
  async insert(db, userId, op) {
    const p = (op.payload ?? {}) as Record<string, unknown>;
    const selectedText = (p.selectedText as string | null) ?? null;
    await db.insert(annotations).values({
      id: op.id,
      userId,
      bookId: (p.bookId as string | null) ?? null,
      type: (p.type as string) ?? "highlight",
      locator: (p.locator as Record<string, unknown> | null) ?? null,
      selectedText,
      normalizedText: selectedText ? normalizeText(selectedText) : null,
      body: (p.body as string | null) ?? null,
      color: (p.color as string | null) ?? null,
      chapter: (p.chapter as string | null) ?? null,
      sourceTitle: (p.sourceTitle as string | null) ?? null,
      visibility: (p.visibility as string) ?? "private",
      containsSpoilers: (p.containsSpoilers as boolean) ?? false,
      isPinned: (p.isPinned as boolean) ?? false,
      updatedAt: new Date(op.clientTs),
      ...(await keptPrivate(db, annotations, annotations.body, userId, op)),
    });
  },
  async update(db, userId, op) {
    const p = (op.payload ?? {}) as Record<string, unknown>;
    const set = changedFields(op, [
      "bookId",
      "type",
      "locator",
      "selectedText",
      "body",
      "color",
      "chapter",
      "visibility",
      "containsSpoilers",
      "isPinned",
    ]);
    if ("selectedText" in p) {
      set.normalizedText = p.selectedText ? normalizeText(p.selectedText as string) : null;
    }
    // Never a club comment: its club reads it whatever its visibility, and it is written online only.
    await db
      .update(annotations)
      .set({ ...set, ...(await keptPrivate(db, annotations, annotations.body, userId, op)) })
      .where(
        and(
          eq(annotations.id, op.id),
          eq(annotations.userId, userId),
          ne(annotations.type, "comment"),
        ),
      );
  },
  async remove(db, userId, op) {
    await db
      .delete(annotations)
      .where(and(eq(annotations.id, op.id), eq(annotations.userId, userId)));
  },
  async listAll(db, userId) {
    return db.select().from(annotations).where(eq(annotations.userId, userId));
  },
  async byKeys(db, userId, keys) {
    return db
      .select()
      .from(annotations)
      .where(and(eq(annotations.userId, userId), inArray(annotations.id, keys)));
  },
  keyOf: (row) => row.id as string,
};

function userBookValues(p: Record<string, unknown>, clientTs: number) {
  const v: Record<string, unknown> = { updatedAt: new Date(clientTs) };
  if ("status" in p) v.status = p.status;
  if ("progress" in p) v.progress = p.progress;
  if ("progressPct" in p) v.progressPct = p.progressPct;
  if ("startedAt" in p) v.startedAt = toDate(p.startedAt as number | null);
  if ("finishedAt" in p) v.finishedAt = toDate(p.finishedAt as number | null);
  if ("pausedAt" in p) v.pausedAt = toDate(p.pausedAt as number | null);
  if ("pausedNote" in p) v.pausedNote = p.pausedNote;
  if ("abandonedAt" in p) v.abandonedAt = toDate(p.abandonedAt as number | null);
  if ("moodTags" in p) v.moodTags = p.moodTags;
  if ("personalNotes" in p) v.personalNotes = p.personalNotes;
  return v;
}

const userBookAdapter: SyncAdapter = {
  async probe(db, userId, op) {
    const bookId = (op.payload as { bookId?: string })?.bookId;
    if (!bookId) return null;
    const [row] = await db
      .select({ updatedAt: userBooks.updatedAt })
      .from(userBooks)
      .where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, bookId)))
      .limit(1);
    return row ? { updatedAt: row.updatedAt?.getTime() ?? 0 } : null;
  },
  // create and update are the same upsert on (user, book): the resolver has already
  // decided whether to apply (greatest client_ts wins).
  async insert(db, userId, op) {
    await this.update(db, userId, op);
  },
  async update(db, userId, op) {
    const p = (op.payload ?? {}) as Record<string, unknown>;
    const bookId = p.bookId as string;
    const values = userBookValues(p, op.clientTs);
    // A queued shelf change carries only the status. Stamp it as the online path does (PUT /library), at the time the reader made it.
    if (typeof p.status === "string") {
      const at = new Date(op.clientTs);
      const startsReading = p.status === "reading" || p.status === "finished";
      const existing = await getUserBook(db, userId, bookId);
      const stamps = statusTimestamp(p.status as UserBookStatus, at);
      if (!("startedAt" in p))
        values.startedAt = existing?.startedAt ?? (startsReading ? at : null);
      for (const [k, v] of Object.entries(stamps)) if (!(k in p)) values[k] = v;
    }
    await db
      .insert(userBooks)
      .values({
        id: op.id,
        userId,
        bookId,
        status: (p.status as string) ?? "want",
        ...values,
      })
      .onConflictDoUpdate({
        target: [userBooks.userId, userBooks.bookId],
        set: values,
      });
    if (p.status === "reading" || p.status === "finished") {
      await recordReadThrough(db, userId, bookId, p.status, new Date(op.clientTs));
    }
  },
  async remove(db, userId, op) {
    const bookId = (op.payload as { bookId?: string })?.bookId;
    if (!bookId) return;
    await removeFromLibrary(db, userId, bookId);
  },
  async listAll(db, userId) {
    return db.select().from(userBooks).where(eq(userBooks.userId, userId));
  },
  async byKeys(db, userId, keys) {
    return db
      .select()
      .from(userBooks)
      .where(and(eq(userBooks.userId, userId), inArray(userBooks.bookId, keys)));
  },
  keyOf: (row) => row.bookId as string,
};

const sessionAdapter: SyncAdapter = {
  appendOnly: true,
  async probe(db, userId, op) {
    const [row] = await db
      .select({ createdAt: readingSessions.createdAt })
      .from(readingSessions)
      .where(and(eq(readingSessions.id, op.id), eq(readingSessions.userId, userId)))
      .limit(1);
    return row ? { updatedAt: row.createdAt?.getTime() ?? 0 } : null;
  },
  async insert(db, userId, op) {
    const p = (op.payload ?? {}) as Record<string, unknown>;
    await db.insert(readingSessions).values({
      id: op.id,
      userId,
      bookId: p.bookId as string,
      startedAt: new Date(p.startedAt as number),
      endedAt: toDate(p.endedAt as number | null),
      pagesRead: (p.pagesRead as number) ?? 0,
      avgWpm: (p.avgWpm as number | null) ?? null,
      lastWpm: (p.lastWpm as number | null) ?? null,
    });
  },
  async update() {
    /* append-only: never reached (resolver returns noop) */
  },
  async remove() {
    /* append-only */
  },
  async listAll(db, userId) {
    return db.select().from(readingSessions).where(eq(readingSessions.userId, userId));
  },
  async byKeys(db, userId, keys) {
    return db
      .select()
      .from(readingSessions)
      .where(and(eq(readingSessions.userId, userId), inArray(readingSessions.id, keys)));
  },
  keyOf: (row) => row.id as string,
};

const VOCAB_TS = sql<number>`coalesce(${vocabulary.updatedAt}, ${vocabulary.createdAt})`;

const vocabularyAdapter: SyncAdapter = {
  async probe(db, userId, op) {
    const [row] = await db
      .select({ ts: VOCAB_TS })
      .from(vocabulary)
      .where(and(eq(vocabulary.id, op.id), eq(vocabulary.userId, userId)))
      .limit(1);
    return row ? { updatedAt: Number(row.ts) } : null;
  },
  async insert(db, userId, op) {
    const p = (op.payload ?? {}) as Record<string, unknown>;
    await db.insert(vocabulary).values({
      id: op.id,
      userId,
      bookId: (p.bookId as string | null) ?? null,
      word: p.word as string,
      definition: p.definition as string,
      contextSentence: (p.contextSentence as string | null) ?? null,
      aiContext: (p.aiContext as string | null) ?? null,
      mastered: (p.mastered as boolean) ?? false,
      lookedUpAt: p.lookedUpAt ? new Date(p.lookedUpAt as number) : new Date(op.clientTs),
      updatedAt: new Date(op.clientTs),
    });
  },
  async update(db, userId, op) {
    const set = changedFields(op, [
      "bookId",
      "word",
      "definition",
      "contextSentence",
      "aiContext",
      "mastered",
    ]);
    await db
      .update(vocabulary)
      .set(set)
      .where(and(eq(vocabulary.id, op.id), eq(vocabulary.userId, userId)));
  },
  async remove(db, userId, op) {
    await db.delete(vocabulary).where(and(eq(vocabulary.id, op.id), eq(vocabulary.userId, userId)));
  },
  async listAll(db, userId) {
    return db.select().from(vocabulary).where(eq(vocabulary.userId, userId));
  },
  async byKeys(db, userId, keys) {
    return db
      .select()
      .from(vocabulary)
      .where(and(eq(vocabulary.userId, userId), inArray(vocabulary.id, keys)));
  },
  keyOf: (row) => row.id as string,
};

async function entryBookId(db: Db, userId: string, id: string) {
  const [row] = await db
    .select({ bookId: diaryEntries.bookId })
    .from(diaryEntries)
    .where(and(eq(diaryEntries.id, id), eq(diaryEntries.userId, userId)))
    .limit(1);
  return row?.bookId;
}

/** A synced rating changes the book's weighted rating, as a web diary write does (domain/diary.ts). */
async function recomputeEntryBook(db: Db, userId: string, id: string) {
  const bookId = await entryBookId(db, userId, id);
  if (bookId) await recomputeBookRating(db, bookId);
}

const diaryAdapter: SyncAdapter = {
  async probe(db, userId, op) {
    const [row] = await db
      .select({ updatedAt: diaryEntries.updatedAt })
      .from(diaryEntries)
      .where(and(eq(diaryEntries.id, op.id), eq(diaryEntries.userId, userId)))
      .limit(1);
    return row ? { updatedAt: row.updatedAt?.getTime() ?? 0 } : null;
  },
  async insert(db, userId, op) {
    const p = (op.payload ?? {}) as Record<string, unknown>;
    await db.insert(diaryEntries).values({
      id: op.id,
      userId,
      bookId: p.bookId as string,
      logDate: p.logDate ? new Date(p.logDate as number) : new Date(op.clientTs),
      ratingHalf: (p.ratingHalf as number | null) ?? null,
      review: (p.review as string | null) ?? null,
      containsSpoilers: (p.containsSpoilers as boolean) ?? false,
      visibility: (p.visibility as string) ?? "private",
      updatedAt: new Date(op.clientTs),
      ...(await keptPrivate(db, diaryEntries, diaryEntries.review, userId, op)),
    });
    await recomputeBookRating(db, p.bookId as string);
  },
  async update(db, userId, op) {
    const p = (op.payload ?? {}) as Record<string, unknown>;
    const set = changedFields(op, ["ratingHalf", "review", "containsSpoilers", "visibility"]);
    if ("logDate" in p) set.logDate = toDate(p.logDate as number | null);
    await db
      .update(diaryEntries)
      .set({ ...set, ...(await keptPrivate(db, diaryEntries, diaryEntries.review, userId, op)) })
      .where(and(eq(diaryEntries.id, op.id), eq(diaryEntries.userId, userId)));
    if ("ratingHalf" in p || "logDate" in p) await recomputeEntryBook(db, userId, op.id);
  },
  async remove(db, userId, op) {
    const bookId = await entryBookId(db, userId, op.id);
    await db
      .delete(diaryEntries)
      .where(and(eq(diaryEntries.id, op.id), eq(diaryEntries.userId, userId)));
    if (bookId) await recomputeBookRating(db, bookId);
  },
  async listAll(db, userId) {
    return db.select().from(diaryEntries).where(eq(diaryEntries.userId, userId));
  },
  async byKeys(db, userId, keys) {
    return db
      .select()
      .from(diaryEntries)
      .where(and(eq(diaryEntries.userId, userId), inArray(diaryEntries.id, keys)));
  },
  keyOf: (row) => row.id as string,
};

export const syncAdapters = {
  annotation: annotationAdapter,
  user_book: userBookAdapter,
  session: sessionAdapter,
  vocabulary: vocabularyAdapter,
  diary: diaryAdapter,
} as const;

/** The pull log's newest and oldest seq, or null when it is empty. */
export async function changeLogRange(db: Db): Promise<{ min: number; max: number } | null> {
  const [row] = await db
    .select({
      min: sql<number | null>`min(${syncChanges.seq})`,
      max: sql<number | null>`max(${syncChanges.seq})`,
    })
    .from(syncChanges);
  return row?.min == null || row.max == null
    ? null
    : { min: Number(row.min), max: Number(row.max) };
}

/** The user's log entries after a seq, oldest first. */
export async function changesAfter(db: Db, userId: string, seq: number, limit: number) {
  return db
    .select({ seq: syncChanges.seq, resource: syncChanges.resource, rowId: syncChanges.rowId })
    .from(syncChanges)
    .where(and(eq(syncChanges.userId, userId), gt(syncChanges.seq, seq)))
    .orderBy(asc(syncChanges.seq))
    .limit(limit);
}

/** Drops log entries older than the cutoff, but never the newest, so the log's range stays readable. */
export async function pruneSyncChanges(db: Db, now = Date.now(), keepDays = 30): Promise<void> {
  const cutoff = new Date(now - keepDays * 86_400_000);
  const range = await changeLogRange(db);
  if (!range) return;
  await db
    .delete(syncChanges)
    .where(and(lt(syncChanges.at, cutoff), lt(syncChanges.seq, range.max)));
}
