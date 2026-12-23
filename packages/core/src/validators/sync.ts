// Offline sync contract: the mobile client queues single-owner writes (annotations, user_books/progress, sessions, vocabulary, diary, reader chapters) and
// flushes them to POST /api/v1/sync; GET ?since= pulls changes. Clubs/social are online-only. The server scopes to the session user and
// never trusts payload.user_id.
import { z } from "zod";
import { userBookStatus } from "../enums";
import { locatorFits } from "./annotation";
import { readerChapterPayload } from "./chapters";
import { createDiaryInput, pastMs } from "./social";

const syncResource = z.enum([
  "annotation",
  "user_book",
  "session",
  "vocabulary",
  "diary",
  "reader_chapter",
]);

/** A place in a book: a Readium Locator, whatever shape the app that wrote it knew. */
const locator = z.record(z.string(), z.unknown()).refine(locatorFits);

// A queued note is a SaveNoteInput (validators/notes.ts), or the fields of an UpdateNoteInput for a change; domain/sync.ts checks it
// there, once it knows which of the two the op is.
const annotationPayload = z.record(z.string(), z.unknown());

const userBookPayload = z.object({
  bookId: z.string().min(1),
  status: userBookStatus.optional(),
  progress: locator.nullable().optional(),
  progressPct: z.number().min(0).max(100).optional(),
  startedAt: z.number().int().nullable().optional(),
  finishedAt: z.number().int().nullable().optional(),
  pausedAt: z.number().int().nullable().optional(),
  pausedNote: z.string().max(2000).nullable().optional(),
  abandonedAt: z.number().int().nullable().optional(),
  moodTags: z.array(z.string().max(60)).max(50).nullable().optional(),
  personalNotes: z.string().max(20_000).nullable().optional(),
});

/** One sitting: it ends after it began, and within a day. */
const sessionPayload = z
  .object({
    bookId: z.string().min(1),
    startedAt: pastMs,
    endedAt: z.number().int().nullable().optional(),
    pagesRead: z.number().int().min(0).max(5000).optional(),
    avgWpm: z.number().min(0).nullable().optional(),
    lastWpm: z.number().min(0).nullable().optional(),
  })
  .refine((s) => !s.endedAt || (s.endedAt >= s.startedAt && s.endedAt - s.startedAt <= 86_400_000));

const vocabularyPayload = z.object({
  bookId: z.string().min(1).nullable().optional(),
  word: z.string().min(1).max(200),
  definition: z.string().min(1).max(20_000),
  contextSentence: z.string().max(20_000).nullable().optional(),
  aiContext: z.string().max(20_000).nullable().optional(),
  mastered: z.boolean().optional(),
  lookedUpAt: z.number().int().optional(),
});

// One queued op. id is a client-generated nanoid: for id-keyed resources it IS the row
// PK (so a replayed create is idempotent). user_book is keyed by (user, bookId) instead;
// its id is carried only to correlate the per-op result.
const syncOp = z.object({
  id: z.string().min(1).max(64),
  resource: syncResource,
  verb: z.enum(["create", "update", "delete"]),
  payload: z.record(z.string(), z.unknown()).optional(),
  clientTs: z.number().int().min(0),
});
export type SyncOp = z.infer<typeof syncOp>;

export const syncPushInput = z.object({
  ops: z.array(syncOp).max(500),
});

export const syncPayloadSchemas = {
  annotation: annotationPayload,
  user_book: userBookPayload,
  session: sessionPayload,
  vocabulary: vocabularyPayload,
  diary: createDiaryInput,
  reader_chapter: readerChapterPayload,
} as const;
