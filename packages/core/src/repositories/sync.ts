// Sync executors: one adapter per single-owner resource. The pure conflict decision is domain/sync.ts (resolveSyncOp); this file only executes
// it against D1, scoped to the session user (payload.user_id never trusted).
import { toDate } from "@dustinedwards/site-runtime/time";
import { and, eq, lt, sql } from "drizzle-orm";
import type { Db } from "../db";
import type { UserBookStatus } from "../enums";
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
import { DAY_MS } from "../time";

/** The listed keys the op's payload carries, plus the op's timestamp as `updatedAt`. */
function changedFields(op: SyncOp, keys: string[]): Record<string, unknown> {
  const p = (op.payload ?? {}) as Record<string, unknown>;
  const set: Record<string, unknown> = { updatedAt: new Date(op.clientTs) };
  for (const k of keys) if (k in p) set[k] = p[k];
  return set;
}

export type Existing = { updatedAt: number } | null;

export type SyncAdapter = {
  probe(db: Db, userId: string, op: SyncOp): Promise<Existing>;
  insert(db: Db, userId: string, op: SyncOp): Promise<void>;
  update(db: Db, userId: string, op: SyncOp): Promise<void>;
  remove(db: Db, userId: string, op: SyncOp): Promise<void>;
};

// A queued note is saved and changed by domain/read-notes.ts, the same way as an online one; this adapter only finds and removes.
const annotationAdapter: Omit<SyncAdapter, "insert" | "update"> = {
  async probe(db, userId, op) {
    const [row] = await db
      .select({ updatedAt: annotations.updatedAt })
      .from(annotations)
      .where(and(eq(annotations.id, op.id), eq(annotations.userId, userId)))
      .limit(1);
    return row ? { updatedAt: row.updatedAt?.getTime() ?? 0 } : null;
  },
  async remove(db, userId, op) {
    await db
      .delete(annotations)
      .where(and(eq(annotations.id, op.id), eq(annotations.userId, userId)));
  },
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
        userId,
        bookId,
        status: (p.status as string) ?? "want",
        ...values,
      })
      .onConflictDoUpdate({
        target: [userBooks.userId, userBooks.bookId],
        set: values,
      });
    if (typeof p.status === "string") {
      const status = p.status as UserBookStatus;
      await recordReadThrough(db, userId, bookId, status, new Date(op.clientTs));
    }
  },
  async remove(db, userId, op) {
    const bookId = (op.payload as { bookId?: string })?.bookId;
    if (!bookId) return;
    await removeFromLibrary(db, userId, bookId);
  },
};

// A queued session is written by domain/library.ts, with the streak it counts toward.
const sessionAdapter: Omit<SyncAdapter, "insert" | "update" | "remove"> = {
  async probe(db, userId, op) {
    const [row] = await db
      .select({ createdAt: readingSessions.createdAt })
      .from(readingSessions)
      .where(and(eq(readingSessions.id, op.id), eq(readingSessions.userId, userId)))
      .limit(1);
    return row ? { updatedAt: row.createdAt?.getTime() ?? 0 } : null;
  },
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
};

// A queued diary entry is written by domain/diary.ts, the same way as an online one.
const diaryAdapter: Omit<SyncAdapter, "insert" | "update" | "remove"> = {
  async probe(db, userId, op) {
    const [row] = await db
      .select({ updatedAt: diaryEntries.updatedAt })
      .from(diaryEntries)
      .where(and(eq(diaryEntries.id, op.id), eq(diaryEntries.userId, userId)))
      .limit(1);
    return row ? { updatedAt: row.updatedAt?.getTime() ?? 0 } : null;
  },
};

export const syncAdapters = {
  annotation: annotationAdapter,
  user_book: userBookAdapter,
  session: sessionAdapter,
  vocabulary: vocabularyAdapter,
  diary: diaryAdapter,
} as const;

/** Drops the change log's entries older than the cutoff. Triggers (migration 0034) still write it; no app reads it. */
export async function pruneSyncChanges(db: Db, now = Date.now(), keepDays = 30): Promise<void> {
  await db.delete(syncChanges).where(lt(syncChanges.at, new Date(now - keepDays * DAY_MS)));
}
