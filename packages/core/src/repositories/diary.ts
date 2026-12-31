// diary_entries is the single home for ratings and reviews (one entry per read-through, re-reads free); book and profile ratings
// derive from the LATEST entry per (user, book). Events and authorization are in domain/diary.ts.
import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { type Db, inList } from "../db";
import { uniqueSlug } from "@drdustinedwards/site-helpers/slug";
import { books, diaryEntries } from "../schema";
import { visibleTo } from "./catalog/books";
import { signalBook, type SignalBook } from "./library";

export type DiaryEntry = typeof diaryEntries.$inferSelect;

const own = (userId: string, entryId: string) =>
  and(eq(diaryEntries.id, entryId), eq(diaryEntries.userId, userId));

export async function createEntry(
  db: Db,
  userId: string,
  input: {
    bookId: string;
    logDate?: number;
    ratingHalf?: number | null;
    review?: string | null;
    containsSpoilers?: boolean;
    visibility?: string;
    clubId?: string | null;
    bookTitle: string;
    heldAt?: Date | null;
  },
  /** An entry made offline brings its id and when it was written. */
  queued: { id?: string; now?: Date } = {},
): Promise<DiaryEntry> {
  const now = queued.now ?? new Date();
  const [row] = await db
    .insert(diaryEntries)
    .values({
      id: queued.id,
      updatedAt: now,
      userId,
      bookId: input.bookId,
      logDate: input.logDate ? new Date(input.logDate) : now,
      ratingHalf: input.ratingHalf ?? null,
      review: input.review ?? null,
      containsSpoilers: input.containsSpoilers ?? false,
      visibility: input.visibility ?? "private",
      heldAt: input.heldAt ?? null,
      clubId: input.clubId ?? null,
      slug: await uniqueSlug(input.bookTitle, { fallback: "entry" }),
    })
    .returning();
  return row;
}

export async function updateEntry(
  db: Db,
  userId: string,
  entryId: string,
  patch: {
    logDate?: number;
    ratingHalf?: number | null;
    review?: string | null;
    containsSpoilers?: boolean;
    visibility?: string;
    clubId?: string | null;
    heldAt?: Date | null;
  },
  now = new Date(),
): Promise<DiaryEntry | null> {
  const set: Record<string, unknown> = { updatedAt: now };
  if (patch.logDate !== undefined) set.logDate = new Date(patch.logDate);
  if (patch.ratingHalf !== undefined) set.ratingHalf = patch.ratingHalf;
  if (patch.review !== undefined) set.review = patch.review;
  if (patch.containsSpoilers !== undefined) set.containsSpoilers = patch.containsSpoilers;
  if (patch.visibility !== undefined) set.visibility = patch.visibility;
  if (patch.clubId !== undefined) set.clubId = patch.clubId;
  if (patch.heldAt !== undefined) set.heldAt = patch.heldAt;
  const [row] = await db.update(diaryEntries).set(set).where(own(userId, entryId)).returning();
  return row ?? null;
}

export async function deleteEntry(db: Db, userId: string, entryId: string): Promise<void> {
  await db.delete(diaryEntries).where(own(userId, entryId));
}

export async function getEntryById(db: Db, entryId: string): Promise<DiaryEntry | null> {
  const [row] = await db.select().from(diaryEntries).where(eq(diaryEntries.id, entryId)).limit(1);
  return row ?? null;
}

export async function listEntriesForUser(
  db: Db,
  userId: string,
  viewerId: string | null,
  allowedVisibilities: string[],
  opts: { limit?: number } = {},
): Promise<DiaryEntry[]> {
  if (allowedVisibilities.length === 0) return [];
  return (
    db
      .select()
      .from(diaryEntries)
      .where(
        and(
          eq(diaryEntries.userId, userId),
          // Here and not on the rows read, so a stranger gets a full page of what is theirs to see.
          inArray(diaryEntries.visibility, allowedVisibilities),
          // What the screen holds is its writer's alone to see.
          viewerId === userId ? undefined : isNull(diaryEntries.heldAt),
          visibleTo(diaryEntries.bookId, viewerId),
        ),
      )
      // As latestEntryForBook reads "latest": of one day's entries, the one last changed comes first.
      .orderBy(desc(diaryEntries.logDate), desc(diaryEntries.updatedAt), desc(diaryEntries.id))
      .limit(opts.limit ?? -1)
  );
}

export async function listPublicReviewsForBook(
  db: Db,
  bookId: string,
  limit = 3,
): Promise<DiaryEntry[]> {
  return db
    .select()
    .from(diaryEntries)
    .where(
      and(
        eq(diaryEntries.bookId, bookId),
        eq(diaryEntries.visibility, "public"),
        isNull(diaryEntries.heldAt),
        isNotNull(diaryEntries.review),
      ),
    )
    .orderBy(desc(diaryEntries.logDate), desc(diaryEntries.id))
    .limit(limit);
}

/** Beside libraryRepo.listFinishedForSignals, and like it without uploads. */
export async function listRatedForSignals(
  db: Db,
  userIds: string[],
): Promise<(SignalBook & { ratingHalf: number | null })[]> {
  return db
    .select({ ...signalBook, ratingHalf: diaryEntries.ratingHalf })
    .from(diaryEntries)
    .innerJoin(books, eq(books.id, diaryEntries.bookId))
    .where(
      and(
        inList(diaryEntries.userId, userIds),
        isNotNull(diaryEntries.ratingHalf),
        visibleTo(books.id, null),
      ),
    );
}

export async function latestEntryForBook(
  db: Db,
  userId: string,
  bookId: string,
): Promise<DiaryEntry | null> {
  const [row] = await db
    .select()
    .from(diaryEntries)
    .where(and(eq(diaryEntries.userId, userId), eq(diaryEntries.bookId, bookId)))
    .orderBy(desc(diaryEntries.logDate), desc(diaryEntries.updatedAt))
    .limit(1);
  return row ?? null;
}

/** The latest rating per book id this viewer may see, in one query (same "latest" as latestEntryForBook); a book with no such entry is absent. */
export async function latestRatingsForBooks(
  db: Db,
  userId: string,
  viewerId: string | null,
  allowedVisibilities: string[],
  bookIds: readonly string[],
): Promise<Map<string, number | null>> {
  const latest = new Map<string, number | null>();
  if (bookIds.length === 0) return latest;
  const rows = await db
    .select({ bookId: diaryEntries.bookId, ratingHalf: diaryEntries.ratingHalf })
    .from(diaryEntries)
    .where(
      and(
        eq(diaryEntries.userId, userId),
        inArray(diaryEntries.visibility, allowedVisibilities),
        viewerId === userId ? undefined : isNull(diaryEntries.heldAt),
        inList(diaryEntries.bookId, bookIds),
      ),
    )
    .orderBy(desc(diaryEntries.logDate), desc(diaryEntries.updatedAt));
  for (const r of rows) if (!latest.has(r.bookId)) latest.set(r.bookId, r.ratingHalf ?? null);
  return latest;
}

// Recomputed in core after every diary write (not by triggers): each user's LATEST rated entry averages into weighted_rating (stars,
// rating_half / 2); rating_count is distinct raters. Ratings are anonymous, so all visibilities count; only review TEXT is visibility-gated.
export async function recomputeBookRating(db: Db, bookId: string): Promise<void> {
  // Latest = the newest log date, then the newest edit.
  await db.run(sql`
    UPDATE books SET (weighted_rating, rating_count) = (
      SELECT avg(rating_half) / 2, count(*) FROM (
        SELECT rating_half,
          row_number() OVER (PARTITION BY user_id ORDER BY log_date DESC, updated_at DESC, id DESC) AS nth
        FROM diary_entries WHERE book_id = ${bookId} AND rating_half IS NOT NULL
      ) WHERE nth = 1
    ) WHERE id = ${bookId}`);
}
