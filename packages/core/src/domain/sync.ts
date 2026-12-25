// Offline sync. resolveSyncOp is the PURE conflict-resolution core; applySync runs it against D1. Contract:
//   - create: insert if absent; a replayed create (client id already present) is an
//     idempotent no-op. Client nanoids make offline creates safe to replay.
//   - update: row-level LWW on updated_at -- apply only if the op is at least as new as
//     the stored row; an update for a missing row upserts (create op was lost).
//   - user_book progress: greatest client_ts wins (LWW on updated_at, which we stamp
//     from client_ts on every synced write).
//   - session: append-only; only create applies, updates/deletes are no-ops.
//   - delete: idempotent; deleting a missing row is success. A delete older than the row's last change is stale, like an update: the
//     later change, made on another device, is kept, and the phone tells the reader so by the answer's reason.
//   - reader_chapter: no conflict to resolve. The earliest reached and finished times win, so it always applies; it is never deleted.
//     A synced position (user_book with progress) also records the chapter it is in, as PUT /books/:id/progress does.
//   - clientTs is clamped to now + 5 minutes, so a wrong clock cannot win every later conflict.
// Every op is scoped to the session user; payload.user_id is never trusted.
import { logEvent } from "@dustinedwards/site-runtime/log";
import { toDate } from "@dustinedwards/site-runtime/time";
import type { StructuredCaller } from "../companion/client";
import { isRefusedRow, type Db } from "../db";
import type { UserBookStatus } from "../enums";
import { syncAdapters, type Existing } from "../repositories/sync";
import { syncPayloadSchemas, type SyncOp } from "../validators/sync";
import type { readerChapterPayload } from "../validators/chapters";
import type { z } from "zod";
import { DomainError, domainErrors } from "./errors";
import { createEntry, deleteEntry, updateEntry } from "./diary";
import { isAllowed } from "./word-filter";
import { getEntryById } from "../repositories/diary";
import type { EventActor } from "../events";
import type { CreateDiaryInput } from "../validators/social";
import { getBookById } from "../repositories/catalog";
import { getUserBook } from "../repositories/library";
import { heldToBook, recordPlace, syncReaderChapter } from "./reader-chapters";
import { announceStatus, recordReadingSession } from "./library";
import type { SaveNoteResult } from "@foxing/types";
import { getProfileById } from "../repositories/profiles";
import { queuedNoteInput, updateNoteInput } from "../validators/notes";
import { noteVisibility } from "../enums";
import { removeNote, saveNote, updateNote } from "./read-notes";
import { mayScreen } from "./screen";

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
      if (!existing) return { action: "noop", reason: "missing_ok" };
      return op.clientTs >= existing.updatedAt
        ? { action: "delete" }
        : { action: "noop", reason: "stale" };
  }
}

export type SyncOpResult = {
  id: string;
  status: "applied" | "skipped";
  action: SyncDecision["action"];
  reason?: string;
  error?: string;
  /** A queued note or review: why it was saved as private instead of shared. Never dropped. */
  keptPrivate?: SaveNoteResult["keptPrivate"];
  /** The op may still apply: keep it queued and send it again. Set on a failure that is not the op's own fault. */
  retry?: boolean;
};

/** A device clock may run ahead a little; past this a stamp would beat every honest later edit. */
const MAX_CLOCK_SKEW_MS = 5 * 60_000;

function statusOf(op: SyncOp): { bookId: string; status: UserBookStatus } | null {
  const p = (op.payload ?? {}) as { bookId?: string; status?: UserBookStatus };
  return p.bookId && p.status ? { bookId: p.bookId, status: p.status } : null;
}

export type SyncOptions = {
  screen?: StructuredCaller | null;
  bucket?: R2Bucket;
  /** Told of each chapter whose shared notes changed, for the read's open screens. */
  noteChanged?: (at: { readId: string; chapterId: string }) => Promise<void>;
};

const NOTE_CHANGES = ["body", "color", "visibility", "readId", "containsSpoilers"] as const;

/**
 * One queued note, through the same door as an online one (read-notes.ts), so the gate and the word filter decide who sees it. A
 * note the gate will not share is kept, private, and the answer says why. A payload the note rules refuse is final, not retried.
 */
async function applyNoteOp(
  db: Db,
  userId: string,
  op: SyncOp,
  { screen, bucket, noteChanged }: SyncOptions,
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
  // An older app sends null for a field it leaves out. Two may be null: the book of a passage from outside Foxing, and a note's body
  // in a change, which clears it.
  const p = Object.fromEntries(
    Object.entries((op.payload ?? {}) as Record<string, unknown>).filter(
      ([key, value]) =>
        value !== null || key === "bookId" || (key === "body" && decision.action === "update"),
    ),
  );
  const opts = { queued: true, now, screen, bucket };
  let keptPrivate: SaveNoteResult["keptPrivate"] = null;
  let shared: { readId: string; chapterId: string } | null | undefined;
  if (decision.action === "noop")
    return { id: op.id, status: "skipped", action: "noop", reason: decision.reason };
  if (decision.action === "delete") shared = await removeNote(db, userId, op.id);
  if (decision.action === "insert") {
    const input = queuedNoteInput.safeParse({ ...p, id: op.id });
    const profile = input.success ? await getProfileById(db, userId) : null;
    if (!input.success || !profile) return invalid;
    ({ keptPrivate, shared } = await saveNote(db, profile, input.data, opts));
  }
  if (decision.action === "update") {
    // A visibility this server no longer knows is kept as private, like a new note's.
    const known = noteVisibility.safeParse(p.visibility ?? "private").success;
    const fields = Object.fromEntries(NOTE_CHANGES.filter((k) => k in p).map((k) => [k, p[k]]));
    const input = updateNoteInput.safeParse(
      known ? fields : { ...fields, visibility: "private", readId: undefined },
    );
    if (!input.success) return invalid;
    const saved = await updateNote(db, userId, op.id, input.data, opts);
    keptPrivate = known ? (saved?.keptPrivate ?? null) : "unknown_visibility";
    shared = saved?.shared;
  }
  if (shared) await noteChanged?.(shared);
  return { id: op.id, status: "applied", action: decision.action, keptPrivate };
}

/** One queued diary entry, through the same door as an online one (diary.ts). Words the filter refuses are kept, as private. */
async function applyDiaryOp(db: Db, actor: EventActor, op: SyncOp): Promise<SyncOpResult> {
  const decision = resolveSyncOp(await syncAdapters.diary.probe(db, actor.userId, op), op);
  if (decision.action === "noop")
    return { id: op.id, status: "skipped", action: "noop", reason: decision.reason };
  const now = new Date(op.clientTs);
  let keptPrivate: SaveNoteResult["keptPrivate"] = null;
  try {
    if (decision.action === "delete") await deleteEntry(db, actor, op.id);
    else {
      const p = op.payload as CreateDiaryInput;
      const stored = decision.action === "update" ? await getEntryById(db, op.id) : null;
      const review = p.review === undefined ? stored?.review : p.review;
      const wanted = p.visibility ?? stored?.visibility ?? "private";
      const agreed = wanted === "private" || (await mayScreen(db, actor, review));
      const allowed = wanted === "private" || isAllowed(review);
      // The phone is told why, as for a note (read-notes.ts).
      if (!allowed) keptPrivate = "not_allowed";
      else if (!agreed) keptPrivate = "not_agreed";
      const input = allowed && agreed ? p : { ...p, visibility: "private" as const };
      if (stored) await updateEntry(db, actor, op.id, input, now);
      else await createEntry(db, actor, input, { id: op.id, now });
    }
  } catch (err) {
    // What the diary refuses (a book that is gone) will be refused again: final.
    if (err instanceof DomainError && err.status < 500)
      return { id: op.id, status: "skipped", action: "noop", error: "invalid_payload" };
    throw err;
  }
  return { id: op.id, status: "applied", action: decision.action, keptPrivate };
}

/** One queued reading session: written once, with the streak it counts toward, and never changed. */
async function applySessionOp(db: Db, userId: string, op: SyncOp): Promise<SyncOpResult> {
  const existing = await syncAdapters.session.probe(db, userId, op);
  const decision = resolveSyncOp(existing, op, { appendOnly: true });
  if (decision.action === "noop")
    return { id: op.id, status: "skipped", action: "noop", reason: decision.reason };
  const p = op.payload as z.infer<typeof syncPayloadSchemas.session>;
  await recordReadingSession(db, {
    ...p,
    id: op.id,
    userId,
    startedAt: new Date(p.startedAt),
    endedAt: toDate(p.endedAt),
  });
  return { id: op.id, status: "applied", action: decision.action };
}

export async function applySync(
  db: Db,
  userId: string,
  ops: SyncOp[],
  opts: SyncOptions = {},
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
        results.push(await applyNoteOp(db, userId, op, opts));
        continue;
      }

      if (op.resource === "session") {
        results.push(await applySessionOp(db, userId, op));
        continue;
      }

      if (op.resource === "diary") {
        results.push(await applyDiaryOp(db, { userId, screen: opts.screen }, op));
        continue;
      }

      // A shelf row is written only for a book this reader may see, as PUT /library and PUT /books/:id/progress refuse it.
      const kept = op.resource === "user_book" && op.verb !== "delete" ? op.payload : null;
      const book = kept ? await getBookById(db, kept.bookId as string, userId) : null;
      if (kept && !book) throw domainErrors.notFound("Book not found.");
      const adapter = syncAdapters[op.resource];
      const existing = await adapter.probe(db, userId, op);
      // A queued shelf change (user_book with a status) writes the same events as PUT /library once it applies.
      const shelf = op.resource === "user_book" && op.verb !== "delete" ? statusOf(op) : null;
      const before = shelf ? (await getUserBook(db, userId, shelf.bookId))?.status : null;
      const decision = resolveSyncOp(existing, op);

      switch (decision.action) {
        case "insert":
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
      if (shelf) await announceStatus(db, { userId }, shelf.bookId, shelf.status, before ?? null);
      if (book && kept?.progress)
        await recordPlace(db, userId, book, kept.progress, heldToBook(op.clientTs, book));
      results.push({ id: op.id, status: "applied", action: decision.action });
    } catch (err) {
      // What the rules refuse (a chapter that is closed, a book that is gone, an id that is another row's) will be refused again: final.
      if ((err instanceof DomainError && err.status < 500) || isRefusedRow(err)) {
        results.push({ id: op.id, status: "skipped", action: "noop", error: "invalid_payload" });
        continue;
      }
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
