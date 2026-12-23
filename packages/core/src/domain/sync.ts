// Offline sync. resolveSyncOp is the PURE conflict-resolution core; applySync/pullSync run it against D1. Contract:
//   - create: insert if absent; a replayed create (client id already present) is an
//     idempotent no-op. Client nanoids make offline creates safe to replay.
//   - update: row-level LWW on updated_at -- apply only if the op is at least as new as
//     the stored row; an update for a missing row upserts (create op was lost).
//   - user_book progress: greatest client_ts wins (LWW on updated_at, which we stamp
//     from client_ts on every synced write).
//   - session: append-only; only create applies, updates/deletes are no-ops.
//   - delete: idempotent; deleting a missing row is success.
//   - reader_chapter: no conflict to resolve. The earliest reached and finished times win, so it always applies; it is never deleted.
//     A synced position (user_book with progress) also records the chapter it is in, as PUT /books/:id/progress does.
//   - clientTs is clamped to now + 5 minutes, so a wrong clock cannot win every later conflict.
//   - pull: a server-assigned cursor over a change log written by triggers (migration 0034); deletes come back as keys.
// Every op is scoped to the session user; payload.user_id is never trusted.
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { StructuredCaller } from "../companion/client";
import type { Db } from "../db";
import type { UserBookStatus } from "../enums";
import { changeLogRange, changesAfter, syncAdapters, type Existing } from "../repositories/sync";
import { syncPayloadSchemas, type SyncOp, type SyncResource } from "../validators/sync";
import type { readerChapterPayload } from "../validators/chapters";
import type { z } from "zod";
import { DomainError, domainErrors } from "./errors";
import { getBookById } from "../repositories/catalog";
import { getUserBook } from "../repositories/library";
import { recordPlace, syncReaderChapter } from "./reader-chapters";
import { announceStatus, recordReadingSession } from "./library";
import type { SaveNoteResult } from "@foxing/types";
import { getProfileById } from "../repositories/profiles";
import { queuedNoteInput, updateNoteInput } from "../validators/notes";
import { NOTE_VISIBILITIES, saveNote, updateNote } from "./read-notes";

type ReaderChapterPayload = z.infer<typeof readerChapterPayload>;

export type SyncDecision =
  | { action: "insert" }
  | { action: "update" }
  | { action: "delete" }
  | { action: "noop"; reason: "replay" | "stale" | "append_only" | "missing_ok" };

export function resolveSyncOp(
  existing: Existing,
  op: { verb: SyncOp["verb"]; clientTs: number },
  opts: { appendOnly?: boolean } = {},
): SyncDecision {
  if (opts.appendOnly) {
    if (op.verb === "create") {
      return existing ? { action: "noop", reason: "replay" } : { action: "insert" };
    }
    return { action: "noop", reason: "append_only" };
  }

  switch (op.verb) {
    case "create":
      return existing ? { action: "noop", reason: "replay" } : { action: "insert" };
    case "update":
      if (!existing) return { action: "insert" };
      return op.clientTs >= existing.updatedAt
        ? { action: "update" }
        : { action: "noop", reason: "stale" };
    default:
      return existing ? { action: "delete" } : { action: "noop", reason: "missing_ok" };
  }
}

export type SyncOpResult = {
  id: string;
  status: "applied" | "skipped";
  action: SyncDecision["action"];
  reason?: string;
  error?: string;
  /** A queued note only: why it was saved as private instead of shared. Never dropped. */
  keptPrivate?: SaveNoteResult["keptPrivate"];
  /** The op may still apply: keep it queued and send it again. Set on a failure that is not the op's own fault. */
  retry?: boolean;
};

/** A device clock may run ahead a little; past this a stamp would beat every honest later edit. */
export const MAX_CLOCK_SKEW_MS = 5 * 60_000;

function statusOf(op: SyncOp): { bookId: string; status: UserBookStatus } | null {
  const p = (op.payload ?? {}) as { bookId?: string; status?: UserBookStatus };
  return p.bookId && p.status ? { bookId: p.bookId, status: p.status } : null;
}

const NOTE_CHANGES = ["body", "color", "visibility", "readId", "containsSpoilers"] as const;

/**
 * One queued note, through the same door as an online one (read-notes.ts), so the gate and the word filter decide who sees it. A
 * note the gate will not share is kept, private, and the answer says why. A payload the note rules refuse is final, not retried.
 */
async function applyNoteOp(
  db: Db,
  userId: string,
  op: SyncOp,
  screen: StructuredCaller | null | undefined,
): Promise<SyncOpResult> {
  const adapter = syncAdapters.annotation;
  const decision = resolveSyncOp(await adapter.probe(db, userId, op), op);
  const invalid: SyncOpResult = {
    id: op.id,
    status: "skipped",
    action: "noop",
    error: "invalid_payload",
  };
  const now = new Date(op.clientTs);
  // An older app sends null for a field it leaves out. Only a note's body may be null, and only in a change, where it clears it.
  const p = Object.fromEntries(
    Object.entries((op.payload ?? {}) as Record<string, unknown>).filter(
      ([key, value]) => value !== null || (key === "body" && decision.action === "update"),
    ),
  );
  let keptPrivate: SaveNoteResult["keptPrivate"] = null;
  try {
    if (decision.action === "noop")
      return { id: op.id, status: "skipped", action: "noop", reason: decision.reason };
    if (decision.action === "delete") await adapter.remove(db, userId, op);
    if (decision.action === "insert") {
      const input = queuedNoteInput.safeParse({ ...p, id: op.id });
      const profile = input.success ? await getProfileById(db, userId) : null;
      if (!input.success || !profile) return invalid;
      ({ keptPrivate } = await saveNote(db, profile, input.data, { queued: true, now, screen }));
    }
    if (decision.action === "update") {
      // A visibility this server no longer knows is kept as private, like a new note's.
      const known = (NOTE_VISIBILITIES as readonly unknown[]).includes(p.visibility ?? "private");
      const fields = Object.fromEntries(NOTE_CHANGES.filter((k) => k in p).map((k) => [k, p[k]]));
      const input = updateNoteInput.safeParse(
        known ? fields : { ...fields, visibility: "private", readId: undefined },
      );
      if (!input.success) return invalid;
      const saved = await updateNote(db, userId, op.id, input.data, { queued: true, now, screen });
      keptPrivate = known ? (saved?.keptPrivate ?? null) : "unknown_visibility";
    }
  } catch (err) {
    // What the note rules refuse (a book that is gone, a chapter of another book) will be refused again: final.
    if (err instanceof DomainError && err.status < 500) return invalid;
    throw err;
  }
  return { id: op.id, status: "applied", action: decision.action, keptPrivate };
}

export async function applySync(
  db: Db,
  userId: string,
  ops: SyncOp[],
  screen?: StructuredCaller | null,
): Promise<SyncOpResult[]> {
  const results: SyncOpResult[] = [];
  const latest = Date.now() + MAX_CLOCK_SKEW_MS;
  for (const op of ops) {
    try {
      if (op.clientTs > latest) op.clientTs = latest;
      if (op.verb !== "delete") {
        const schema = syncPayloadSchemas[op.resource];
        const parsed = schema.safeParse(op.payload ?? {});
        if (!parsed.success) {
          results.push({ id: op.id, status: "skipped", action: "noop", error: "invalid_payload" });
          continue;
        }
        op.payload = parsed.data as Record<string, unknown>;
      }

      if (op.resource === "reader_chapter") {
        if (op.verb === "delete") {
          results.push({ id: op.id, status: "skipped", action: "noop", reason: "append_only" });
          continue;
        }
        await syncReaderChapter(db, userId, op.payload as ReaderChapterPayload, new Date());
        results.push({ id: op.id, status: "applied", action: "update" });
        continue;
      }

      if (op.resource === "annotation") {
        results.push(await applyNoteOp(db, userId, op, screen));
        continue;
      }

      const adapter = syncAdapters[op.resource];
      const existing = await adapter.probe(db, userId, op);
      // A queued shelf change (user_book with a status) writes the same events as PUT /library once it applies.
      const shelf = op.resource === "user_book" && op.verb !== "delete" ? statusOf(op) : null;
      const wasFinished = shelf
        ? (await getUserBook(db, userId, shelf.bookId))?.status === "finished"
        : false;
      const decision = resolveSyncOp(existing, op, { appendOnly: adapter.appendOnly });

      switch (decision.action) {
        case "insert":
          // The streak first: if the insert then fails, the op is retried and the streak write repeats harmlessly. The other
          // order loses the streak for good, because the retry finds the session row and stops as a replay.
          if (op.resource === "session") {
            const p = op.payload as { startedAt: number; pagesRead?: number };
            await recordReadingSession(db, userId, p.startedAt, p.pagesRead ?? 0);
          }
          await adapter.insert(db, userId, op);
          break;
        case "update":
          await adapter.update(db, userId, op);
          break;
        case "delete":
          await adapter.remove(db, userId, op);
          break;
        case "noop":
          results.push({ id: op.id, status: "skipped", action: "noop", reason: decision.reason });
          continue;
      }
      if (shelf) await announceStatus(db, { userId }, shelf.bookId, shelf.status, wasFinished);
      const place = op.resource === "user_book" && op.verb !== "delete" ? op.payload : null;
      const book = place?.progress ? await getBookById(db, place.bookId as string, userId) : null;
      if (book) await recordPlace(db, userId, book, place?.progress, new Date(op.clientTs));
      results.push({ id: op.id, status: "applied", action: decision.action });
    } catch (err) {
      logEvent("sync_apply_failed", { error: err, resource: op.resource }, { level: "error" });
      // A store error is not the op's fault: the client keeps it and sends it again. Only invalid_payload is final.
      results.push({
        id: op.id,
        status: "skipped",
        action: "noop",
        error: "apply_failed",
        retry: true,
      });
    }
  }
  return results;
}

type PulledResource = keyof typeof syncAdapters;

// reader_chapter is push only: a device reads its chapter records with the book's reader page.
const PULL_RESOURCES: PulledResource[] = [
  "annotation",
  "user_book",
  "session",
  "vocabulary",
  "diary",
];

/** How many pull-log entries one pull reads; `more` says to pull again from the new cursor. */
const PULL_PAGE = 500;
/** D1 allows 100 bound values in a query; the user id takes one. */
const KEY_CHUNK = 50;

export type SyncPull = {
  /** The server-assigned position to send back as `since`. Never a clock time. */
  cursor: number;
  /** Rows that exist now, by resource. */
  changes: Record<string, unknown[]>;
  /** Keys of rows changed since and gone now (a user_book's key is its book id), by resource. */
  deleted: Record<string, string[]>;
  /** True when the device had nothing to go on and `changes` is everything it has. */
  full: boolean;
  /** True when the log held more than one page: pull again from `cursor`. */
  more: boolean;
};

/**
 * Pull everything after a server-assigned cursor. Triggers on the synced tables log every insert, update and delete with an
 * increasing seq, so a row written late from an offline device, written on the web, or deleted still reaches every device.
 * A cursor of 0, one past the newest seq (a pre-seq millisecond cursor), or one older than the pruned log is a full pull.
 */
export async function pullSync(db: Db, userId: string, since: number): Promise<SyncPull> {
  const range = await changeLogRange(db);
  const stale = !range || since <= 0 || since > range.max || since < range.min - 1;
  if (stale) {
    // Read the log's head first: a write that lands during the listing is then sent again by the next pull.
    const head = range?.max ?? 0;
    const changes: Record<string, unknown[]> = {};
    for (const resource of PULL_RESOURCES) {
      changes[resource] = await syncAdapters[resource].listAll(db, userId);
    }
    return { cursor: head, changes, deleted: {}, full: true, more: false };
  }

  const log = await changesAfter(db, userId, since, PULL_PAGE);
  const keys = new Map<PulledResource, Set<string>>();
  for (const entry of log) {
    const resource = entry.resource as PulledResource;
    if (!(resource in syncAdapters)) continue;
    const set = keys.get(resource) ?? new Set<string>();
    set.add(entry.rowId);
    keys.set(resource, set);
  }

  const changes: Record<string, unknown[]> = {};
  const deleted: Record<string, string[]> = {};
  for (const resource of PULL_RESOURCES) {
    const wanted = [...(keys.get(resource) ?? [])];
    const adapter = syncAdapters[resource];
    const rows: unknown[] = [];
    for (let i = 0; i < wanted.length; i += KEY_CHUNK) {
      rows.push(...(await adapter.byKeys(db, userId, wanted.slice(i, i + KEY_CHUNK))));
    }
    changes[resource] = rows;
    const present = new Set(rows.map((r) => adapter.keyOf(r as Record<string, unknown>)));
    const gone = wanted.filter((k) => !present.has(k));
    if (gone.length) deleted[resource] = gone;
  }

  const cursor = log.length ? log[log.length - 1].seq : since;
  return { cursor, changes, deleted, full: false, more: log.length === PULL_PAGE };
}

/** Rejects a resource the sync protocol does not own, so online-only data (clubs, social) never goes through the single-owner path. */
export function assertSyncResource(resource: string): asserts resource is SyncResource {
  if (!(resource in syncAdapters)) {
    throw domainErrors.validation(`Resource '${resource}' is not syncable.`);
  }
}
