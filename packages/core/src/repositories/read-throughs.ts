// A reader's trips through a book: one row each, and only one open (read_throughs_open_uq). A shelf status opens and closes them.
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db";
import type { UserBookStatus } from "../enums";
import { readThroughs } from "../schema";

/** Another status this soon after finishing takes the finish back: a slip of the menu, not a second trip through the book. */
const SLIP_MS = 10 * 60_000;

/** How far the reader's open trip through a book has come; null when none is open. */
export async function openTripPct(db: Db, userId: string, bookId: string): Promise<number | null> {
  const [open] = await db
    .select({ pct: readThroughs.progressPct })
    .from(readThroughs)
    .where(
      and(
        eq(readThroughs.userId, userId),
        eq(readThroughs.bookId, bookId),
        isNull(readThroughs.finishedAt),
      ),
    );
  return open?.pct ?? null;
}

/** For the batch that has just saved a place on the shelf at `now`: the open trip comes to it too, unless that save was refused. */
export const moveOpenTrip = (
  db: Db,
  userId: string,
  bookId: string,
  now: Date,
  progressPct: number,
) =>
  db
    .update(readThroughs)
    .set({ progressPct })
    .where(
      and(
        eq(readThroughs.userId, userId),
        eq(readThroughs.bookId, bookId),
        isNull(readThroughs.finishedAt),
        sql`EXISTS (SELECT 1 FROM user_books b WHERE b.user_id = ${userId} AND b.book_id = ${bookId}
          AND b.status = 'reading' AND b.updated_at = ${now.getTime()} AND b.progress_pct = ${progressPct})`,
      ),
    )
    .returning({ id: readThroughs.id });

/** Reading opens a read-through or updates the open one; finished closes it, or records one if the book has none; the rest only take back a slip. */
export async function recordReadThrough(
  db: Db,
  userId: string,
  bookId: string,
  status: UserBookStatus,
  now: Date,
  progressPct?: number,
): Promise<void> {
  const [last] = await db
    .select()
    .from(readThroughs)
    .where(and(eq(readThroughs.userId, userId), eq(readThroughs.bookId, bookId)))
    .orderBy(desc(readThroughs.startedAt))
    .limit(1);
  const done = status === "finished";
  const pct = done ? 100 : progressPct;
  const finished = last?.finishedAt;
  const slip = !done && !!finished && now.getTime() - finished.getTime() < SLIP_MS;

  if (last && (!finished || slip)) {
    const finishedAt = done ? (now < last.startedAt ? last.startedAt : now) : null;
    if (pct !== undefined || slip) {
      await db
        .update(readThroughs)
        .set({ progressPct: pct, finishedAt })
        .where(
          // A slip stays finished when another write opened a trip meanwhile: only one may be open.
          sql`${readThroughs.id} = ${last.id} AND NOT EXISTS (SELECT 1 FROM read_throughs o WHERE o.user_id = ${userId}
            AND o.book_id = ${bookId} AND o.finished_at IS NULL AND o.id != ${last.id})`,
        );
    }
  } else if (status === "reading" || (done && !last)) {
    // Two saves at once open one trip: the second finds it open and leaves it.
    const trip = { userId, bookId, startedAt: now, finishedAt: done ? now : null };
    await db
      .insert(readThroughs)
      .values({ ...trip, progressPct: pct })
      .onConflictDoNothing();
  }
}
