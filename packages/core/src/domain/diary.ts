// diary_entries is THE rating + review home. Creating an entry emits 'reviewed' (review text) or 'rated', RESPECTING visibility: a private
// entry emits NO event. It never emits 'finished': library status already emits finished_book, so the diary must not double-count.
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db";
import { emit, type EventActor } from "../events";
import { getBookById } from "../repositories/catalog";
import * as diaryRepo from "../repositories/diary";
import { forgetHeld } from "../repositories/safety";
import { activityEvents } from "../schema";
import type { CreateDiaryInput, UpdateDiaryInput } from "../validators/social";
import { domainErrors } from "./errors";
import { changeHeld, queueHeld, screen } from "./screen";
import { assertAllowed } from "./word-filter";

function hasText(s: string | null | undefined): s is string {
  return typeof s === "string" && s.trim().length > 0;
}

/** The read the rating is shared with; set by read-ratings.ts alone, once it has checked the seat. */
type InRead = { clubId?: string | null };

export async function createEntry(
  db: Db,
  actor: EventActor,
  input: CreateDiaryInput & InRead,
  queued: { id?: string; now?: Date } = {},
): Promise<diaryRepo.DiaryEntry> {
  const title = (await getBookById(db, input.bookId, actor.userId))?.title;
  if (title === undefined) throw domainErrors.notFound("Book not found.");

  const visibility = input.visibility ?? "private";
  if (visibility !== "private") assertAllowed(input.review);
  const hold = visibility === "private" ? null : await screen(db, actor, input.review);
  const entry = await diaryRepo.createEntry(
    db,
    actor.userId,
    { ...input, visibility, heldAt: hold?.at, bookTitle: title },
    queued,
  );

  await queueHeld(db, actor.userId, hold, {
    type: "book_review",
    id: entry.id,
    readId: null,
    text: entry.review ?? "",
  });
  await diaryRepo.recomputeBookRating(db, input.bookId);
  await announce(db, entry, title);
  return entry;
}

/**
 * The feed's line about an entry, written once, when the entry is first shown to anyone: as it is made, on its way out of private, or
 * when a person lets a held one through (POST /admin/reports/:id). A private or held entry reaches no feed, and an edit writes no
 * second line.
 */
export async function announce(
  db: Db,
  entry: diaryRepo.DiaryEntry | null,
  bookTitle?: string,
): Promise<void> {
  if (!entry || entry.visibility === "private" || entry.heldAt) return;
  const type = hasText(entry.review) ? "diary.reviewed" : entry.ratingHalf != null && "diary.rated";
  if (!type) return;
  const [line] = await db
    .select({ id: activityEvents.id })
    .from(activityEvents)
    .where(feedLine(entry))
    .limit(1);
  if (line) return;
  const title = bookTitle ?? (await getBookById(db, entry.bookId, entry.userId))?.title;
  if (title === undefined) return;
  await emit(
    db,
    type,
    { userId: entry.userId },
    {
      bookId: entry.bookId,
      title,
      ratingHalf: entry.ratingHalf,
      visibility: entry.visibility,
      diaryId: entry.id,
    },
  );
}

async function requireOwnedEntry(
  db: Db,
  actor: EventActor,
  entryId: string,
): Promise<diaryRepo.DiaryEntry> {
  const entry = await diaryRepo.getEntryById(db, entryId);
  if (!entry) throw domainErrors.notFound("Diary entry not found.");
  if (entry.userId !== actor.userId) throw domainErrors.forbidden("This is not your entry.");
  return entry;
}

/** The feed's line about an entry or a reading list, which says what the thing itself says to the people it is shown to. */
export const feedLine = (thing: { id: string; userId: string }) =>
  and(eq(activityEvents.userId, thing.userId), eq(activityEvents.targetId, thing.id));

// Editing changes the feed's line and writes no second one (it would spam the feed); the rating aggregate is recomputed because the
// rating may have changed.
export async function updateEntry(
  db: Db,
  actor: EventActor,
  entryId: string,
  patch: UpdateDiaryInput & InRead,
  now?: Date,
): Promise<diaryRepo.DiaryEntry> {
  const entry = await requireOwnedEntry(db, actor, entryId);
  // Text already stored is checked only on its way out of private.
  const shared = (patch.visibility ?? entry.visibility) !== "private";
  const review = patch.review === undefined ? entry.review : patch.review;
  const checked = shared && (patch.review !== undefined || entry.visibility === "private");
  if (checked) assertAllowed(review);
  // A review the screen already holds stays held; one made private again is nobody's to hold.
  const hold = checked && !entry.heldAt ? await screen(db, actor, review) : null;
  const updated = await diaryRepo.updateEntry(
    db,
    actor.userId,
    entryId,
    { ...patch, heldAt: shared ? (hold?.at ?? entry.heldAt) : null },
    now,
  );
  if (!updated) throw domainErrors.notFound("Diary entry not found.");
  await queueHeld(db, actor.userId, hold, {
    type: "book_review",
    id: entryId,
    readId: null,
    text: review ?? "",
  });
  await changeHeld(db, actor.userId, "book_review", entry, { shared, text: review ?? "" });
  await db
    .update(activityEvents)
    .set({
      visibility: updated.heldAt ? "private" : updated.visibility,
      data: sql`json_set(${activityEvents.data}, '$.ratingHalf', ${updated.ratingHalf})`,
    })
    .where(feedLine(updated));
  await announce(db, updated);
  await diaryRepo.recomputeBookRating(db, entry.bookId);
  return updated;
}

export async function deleteEntry(db: Db, actor: EventActor, entryId: string): Promise<void> {
  const entry = await requireOwnedEntry(db, actor, entryId);
  await diaryRepo.deleteEntry(db, actor.userId, entryId);
  await db.delete(activityEvents).where(feedLine(entry));
  await forgetHeld(db, "book_review", entry);
  await diaryRepo.recomputeBookRating(db, entry.bookId);
}
