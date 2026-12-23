// diary_entries is THE rating + review home. Creating an entry emits 'reviewed' (review text) or 'rated', RESPECTING visibility: a private
// entry emits NO event. It never emits 'finished': library status already emits finished_book, so the diary must not double-count.
import { eq } from "drizzle-orm";
import type { Db } from "../db";
import { emit, type EventActor } from "../events";
import * as diaryRepo from "../repositories/diary";
import { forgetHeld } from "../repositories/safety";
import { books } from "../schema";
import type { CreateDiaryInput, UpdateDiaryInput } from "../validators/social";
import { domainErrors } from "./errors";
import { changeHeld, queueHeld, screen } from "./screen";
import { assertAllowed } from "./word-filter";

async function bookTitle(db: Db, bookId: string): Promise<string | null> {
  const [row] = await db
    .select({ title: books.title })
    .from(books)
    .where(eq(books.id, bookId))
    .limit(1);
  return row ? row.title : null;
}

function hasText(s: string | null | undefined): s is string {
  return typeof s === "string" && s.trim().length > 0;
}

export async function createEntry(
  db: Db,
  actor: EventActor,
  input: CreateDiaryInput,
): Promise<diaryRepo.DiaryEntry> {
  const title = await bookTitle(db, input.bookId);
  if (title === null) throw domainErrors.notFound("Book not found.");

  const visibility = input.visibility ?? "private";
  if (visibility !== "private") assertAllowed(input.review);
  const hold = visibility === "private" ? null : await screen(actor.screen, input.review);
  const entry = await diaryRepo.createEntry(db, actor.userId, {
    heldAt: hold?.at,
    bookId: input.bookId,
    logDate: input.logDate,
    ratingHalf: input.ratingHalf ?? null,
    review: input.review ?? null,
    containsSpoilers: input.containsSpoilers,
    visibility,
    bookTitle: title,
  });

  await queueHeld(db, actor.userId, hold, {
    type: "book_review",
    id: entry.id,
    readId: null,
    text: entry.review ?? "",
  });
  await diaryRepo.recomputeBookRating(db, input.bookId);

  // A held review reaches no feed.
  if (visibility !== "private" && !hold) {
    const payload = {
      bookId: input.bookId,
      title,
      ratingHalf: entry.ratingHalf,
      visibility,
      diaryId: entry.id,
    };
    if (hasText(entry.review)) {
      await emit(db, "diary.reviewed", actor, payload);
    } else if (entry.ratingHalf != null) {
      await emit(db, "diary.rated", actor, payload);
    }
  }

  return entry;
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

// Editing does NOT re-emit a feed event (it would spam the feed); the rating aggregate is recomputed because the rating may have changed.
export async function updateEntry(
  db: Db,
  actor: EventActor,
  entryId: string,
  patch: UpdateDiaryInput,
): Promise<diaryRepo.DiaryEntry> {
  const entry = await requireOwnedEntry(db, actor, entryId);
  // Text already stored is checked only on its way out of private.
  const shared = (patch.visibility ?? entry.visibility) !== "private";
  const review = patch.review === undefined ? entry.review : patch.review;
  const checked = shared && (patch.review !== undefined || entry.visibility === "private");
  if (checked) assertAllowed(review);
  // A review the screen already holds stays held; one made private again is nobody's to hold.
  const hold = checked && !entry.heldAt ? await screen(actor.screen, review) : null;
  const updated = await diaryRepo.updateEntry(db, entryId, {
    ...patch,
    heldAt: shared ? (hold?.at ?? entry.heldAt) : null,
  });
  if (!updated) throw domainErrors.notFound("Diary entry not found.");
  await queueHeld(db, actor.userId, hold, {
    type: "book_review",
    id: entryId,
    readId: null,
    text: review ?? "",
  });
  await changeHeld(db, actor.userId, "book_review", entry, { shared, text: review ?? "" });
  await diaryRepo.recomputeBookRating(db, entry.bookId);
  return updated;
}

export async function deleteEntry(db: Db, actor: EventActor, entryId: string): Promise<void> {
  const entry = await requireOwnedEntry(db, actor, entryId);
  await diaryRepo.deleteEntry(db, entryId);
  await forgetHeld(db, "book_review", entry);
  await diaryRepo.recomputeBookRating(db, entry.bookId);
}
