// What a reader has done with each chapter on a trip through a book (a read_throughs row). Reached: a saved position is in the
// chapter. Finished: a saved position is in its last twentieth, or in the next chapter when this one was already reached, or the
// reader said so. Jumping ahead finishes nothing, and times only ever move earlier.
import { and, desc, eq, isNotNull, lt, sql } from "drizzle-orm";
import type { ReaderChapter } from "@foxing/types";
import { chunked, inList, rowsPerInsert, type Db } from "../db";
import { getUserBook } from "../repositories/library";
import { bookChapters, readThroughs, readerChapters } from "../schema";
import { archiveHref, chapterAt, FINISHED_AT } from "./chapter-outline";
import { listChapters, type BookChapterRow } from "./chapters";
import { domainErrors } from "./errors";

type ReaderChapterRow = typeof readerChapters.$inferSelect;

function toReaderChapter(row: ReaderChapterRow): ReaderChapter {
  return {
    chapterId: row.chapterId,
    reachedAt: row.reachedAt?.getTime() ?? null,
    finishedAt: row.finishedAt?.getTime() ?? null,
    revealedAt: row.revealedAt?.getTime() ?? null,
  };
}

/** The file and the progression inside it that a Readium locator names. */
export function locatorPlace(locator: unknown): { href: string; progression: number } | null {
  const l = locator as { href?: unknown; locations?: { progression?: unknown } } | null;
  if (!l || typeof l.href !== "string" || !l.href) return null;
  const p = l.locations?.progression;
  return { href: archiveHref(l.href), progression: typeof p === "number" && p >= 0 ? p : 0 };
}

/** The reader's current trip through the book: the open one, else the last, else a new one. */
async function currentTrip(db: Db, userId: string, bookId: string, now: Date): Promise<string> {
  const [last] = await db
    .select({ id: readThroughs.id })
    .from(readThroughs)
    .where(and(eq(readThroughs.userId, userId), eq(readThroughs.bookId, bookId)))
    .orderBy(sql`${readThroughs.finishedAt} IS NOT NULL`, desc(readThroughs.startedAt))
    .limit(1);
  if (last) return last.id;
  const [made] = await db
    .insert(readThroughs)
    .values({ userId, bookId, startedAt: now })
    .returning({ id: readThroughs.id });
  return made.id;
}

type Mark = { chapterId: string; reachedAt?: Date; finishedAt?: Date };

/** Writes marks on a trip; a time already there stays unless the new one is earlier. Returns the rows as they then stand. */
async function mark(
  db: Db,
  key: { tripId: string; userId: string; bookId: string },
  marks: Mark[],
  source: "position" | "done",
): Promise<ReaderChapter[]> {
  if (marks.length === 0) return [];
  const earliest = (column: string) =>
    sql.raw(
      `min(coalesce(${column}, excluded.${column}), coalesce(excluded.${column}, ${column}))`,
    );
  for (const rows of chunked(marks, rowsPerInsert(8)))
    await db
      .insert(readerChapters)
      .values(
        rows.map((m) => ({
          readThroughId: key.tripId,
          chapterId: m.chapterId,
          userId: key.userId,
          bookId: key.bookId,
          reachedAt: m.reachedAt ?? null,
          finishedAt: m.finishedAt ?? null,
          source,
        })),
      )
      .onConflictDoUpdate({
        target: [readerChapters.readThroughId, readerChapters.chapterId],
        set: { reachedAt: earliest("reached_at"), finishedAt: earliest("finished_at") },
      });
  const rows = await db
    .select()
    .from(readerChapters)
    .where(
      and(
        eq(readerChapters.readThroughId, key.tripId),
        inList(
          readerChapters.chapterId,
          marks.map((m) => m.chapterId),
        ),
      ),
    );
  return rows.map(toReaderChapter);
}

/**
 * A saved position: its chapter is reached, and finished when the position is in the chapter's last twentieth. The chapter before
 * it is finished too if this trip had reached it. Returns the chapters whose record this position touched.
 */
export async function recordPlace(
  db: Db,
  userId: string,
  bookId: string,
  locator: unknown,
  now: Date,
): Promise<ReaderChapter[]> {
  const place = locatorPlace(locator);
  if (!place) return [];
  // Only the chapters with a piece in this file: a long book has hundreds of chapters and a position is saved often.
  const here = await db
    .select({ id: bookChapters.id, position: bookChapters.position, spans: bookChapters.spans })
    .from(bookChapters)
    .where(
      and(
        eq(bookChapters.bookId, bookId),
        sql`EXISTS (SELECT 1 FROM json_each(${bookChapters.spans}) WHERE json_extract(value, '$.href') = ${place.href})`,
      ),
    )
    .orderBy(bookChapters.position);
  const at = chapterAt(here, place.href, place.progression);
  if (!at) return [];

  const tripId = await currentTrip(db, userId, bookId, now);
  // The chapter before, skipping any with no text of its own (a part heading), if this trip reached it and has not finished it.
  const [before] = await db
    .select({ chapterId: readerChapters.chapterId })
    .from(bookChapters)
    .innerJoin(
      readerChapters,
      and(eq(readerChapters.chapterId, bookChapters.id), eq(readerChapters.readThroughId, tripId)),
    )
    .where(
      and(
        eq(
          bookChapters.id,
          sql`(
          SELECT b.id FROM book_chapters b
          WHERE b.book_id = ${bookId} AND b.position < ${at.chapter.position} AND json_array_length(b.spans) > 0
          ORDER BY b.position DESC LIMIT 1)`,
        ),
        isNotNull(readerChapters.reachedAt),
        sql`${readerChapters.finishedAt} IS NULL`,
      ),
    );
  const marks: Mark[] = [
    {
      chapterId: at.chapter.id,
      reachedAt: now,
      finishedAt: at.through >= FINISHED_AT ? now : undefined,
    },
  ];
  if (before) marks.push({ chapterId: before.chapterId, finishedAt: now });
  return mark(db, { tripId, userId, bookId }, marks, "position");
}

/** "Done with this chapter", and with `includeEarlier` every chapter before it. */
export async function finishChapter(
  db: Db,
  userId: string,
  bookId: string,
  chapterId: string,
  includeEarlier: boolean,
  now: Date,
): Promise<ReaderChapter[]> {
  const [chapter] = await db
    .select({ position: bookChapters.position })
    .from(bookChapters)
    .where(and(eq(bookChapters.id, chapterId), eq(bookChapters.bookId, bookId)));
  if (!chapter) throw domainErrors.notFound("Chapter not found.");
  const earlier = includeEarlier
    ? await db
        .select({ id: bookChapters.id })
        .from(bookChapters)
        .where(and(eq(bookChapters.bookId, bookId), lt(bookChapters.position, chapter.position)))
    : [];
  const tripId = await currentTrip(db, userId, bookId, now);
  return mark(
    db,
    { tripId, userId, bookId },
    [chapterId, ...earlier.map((c) => c.id)].map((id) => ({
      chapterId: id,
      reachedAt: now,
      finishedAt: now,
    })),
    "done",
  );
}

/** A chapter record queued on the phone while offline: the earliest time wins, so it is never stale. */
export async function syncReaderChapter(
  db: Db,
  userId: string,
  payload: { bookId: string; chapterId: string; reachedAt?: number; finishedAt?: number },
  now: Date,
): Promise<void> {
  const [chapter] = await db
    .select({ id: bookChapters.id })
    .from(bookChapters)
    .where(and(eq(bookChapters.id, payload.chapterId), eq(bookChapters.bookId, payload.bookId)));
  if (!chapter) throw domainErrors.notFound("Chapter not found.");
  const at = (ms?: number) =>
    ms === undefined ? undefined : new Date(Math.min(ms, now.getTime()));
  const tripId = await currentTrip(db, userId, payload.bookId, now);
  await mark(
    db,
    { tripId, userId, bookId: payload.bookId },
    [
      {
        chapterId: chapter.id,
        reachedAt: at(payload.reachedAt),
        finishedAt: at(payload.finishedAt),
      },
    ],
    payload.finishedAt === undefined ? "position" : "done",
  );
}

/** The reader's records on their current trip through the book. */
export async function readerProgress(
  db: Db,
  userId: string,
  bookId: string,
): Promise<ReaderChapter[]> {
  const rows = await db
    .select()
    .from(readerChapters)
    .where(
      eq(
        readerChapters.readThroughId,
        sql`(SELECT id FROM read_throughs WHERE user_id = ${userId} AND book_id = ${bookId}
             ORDER BY finished_at IS NOT NULL, started_at DESC LIMIT 1)`,
      ),
    );
  return rows.map(toReaderChapter);
}

/** Chapters the reader has finished on any trip through the book. A reveal ("Show me anyway") never counts. */
export async function finishedChapterIds(
  db: Db,
  userId: string,
  bookId: string,
): Promise<Set<string>> {
  const rows = await db
    .selectDistinct({ chapterId: readerChapters.chapterId })
    .from(readerChapters)
    .where(
      and(
        eq(readerChapters.userId, userId),
        eq(readerChapters.bookId, bookId),
        isNotNull(readerChapters.finishedAt),
      ),
    );
  return new Set(rows.map((r) => r.chapterId));
}

/** The chapter the reader's saved position is in, and the file and progression of that position. Null before any is saved. */
export async function savedPlace(
  db: Db,
  userId: string,
  bookId: string,
): Promise<{ chapter: BookChapterRow; href: string; progression: number } | null> {
  const place = locatorPlace((await getUserBook(db, userId, bookId))?.progress);
  if (!place) return null;
  const at = chapterAt(await listChapters(db, bookId), place.href, place.progression);
  return at ? { chapter: at.chapter, ...place } : null;
}
