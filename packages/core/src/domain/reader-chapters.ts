// What a reader has done with each chapter on a trip through a book (a read_throughs row). Reached: a saved position is in the
// chapter. Finished: a saved position is in its last twentieth, or in the next chapter when this one was already reached, or the
// reader said so. Jumping ahead finishes nothing, and times only ever move earlier.
import { and, desc, eq, isNotNull, lt, sql } from "drizzle-orm";
import type { ReaderChapter } from "@foxing/types";
import { chunked, inList, rowsPerInsert, type Db } from "../db";
import { getUserBook } from "../repositories/library";
import { bookChapters, books, readThroughs, readerChapters } from "../schema";
import { chapterAt, FINISHED_AT, hrefKey } from "./chapter-position";
import { ensureChapters, listChapters, type BookChapterRow } from "./chapters";
import { maySeeBook, readGate } from "./read-gate";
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
  return { href: hrefKey(l.href), progression: typeof p === "number" && p >= 0 ? p : 0 };
}

const asPosition = (place: { href: string; progression: number }) => ({
  href: place.href,
  locations: { progression: place.progression },
});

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

type Mark = { chapterId: string; reachedAt?: Date; finishedAt?: Date; revealedAt?: Date };

/** Writes marks on a trip; a time already there stays unless the new one is earlier. Returns the rows as they then stand. */
async function mark(
  db: Db,
  key: { tripId: string; userId: string; bookId: string },
  marks: Mark[],
  source: "position" | "done" | "reveal",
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
          revealedAt: m.revealedAt ?? null,
          source,
        })),
      )
      .onConflictDoUpdate({
        target: [readerChapters.readThroughId, readerChapters.chapterId],
        set: {
          reachedAt: earliest("reached_at"),
          finishedAt: earliest("finished_at"),
          revealedAt: earliest("revealed_at"),
        },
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

/** The chapter a Readium position is in, and how far through it; null when the position is in no chapter. */
export async function chapterAtLocator(
  db: Db,
  book: Pick<typeof books.$inferSelect, "id" | "slug" | "epubUrl">,
  locator: unknown,
  bucket?: R2Bucket,
) {
  const place = locatorPlace(locator);
  if (!place) return null;
  // Only the chapters with a piece in this file: a long book has hundreds of chapters and a position is saved often.
  const inFile = () =>
    db
      .select({ id: bookChapters.id, position: bookChapters.position, spans: bookChapters.spans })
      .from(bookChapters)
      .where(
        and(
          eq(bookChapters.bookId, book.id),
          sql`EXISTS (SELECT 1 FROM json_each(${bookChapters.spans}) WHERE json_extract(value, '$.href') = ${place.href})`,
        ),
      )
      .orderBy(bookChapters.position);
  let here = await inFile();
  // The first position saved in a book whose chapters nobody has asked for yet fills them.
  if (here.length === 0 && (await ensureChapters(db, bucket, book, "if-none")).length > 0)
    here = await inFile();
  return chapterAt(here, asPosition(place));
}

/**
 * A saved position: its chapter is reached, and finished when the position is in the chapter's last twentieth. The chapter before
 * it is finished too if this trip had reached it. Returns the chapters whose record this position touched.
 */
export async function recordPlace(
  db: Db,
  userId: string,
  book: Pick<
    typeof books.$inferSelect,
    "id" | "slug" | "epubUrl" | "sourceType" | "addedBy" | "withdrawnBy"
  >,
  locator: unknown,
  now: Date,
  bucket?: R2Bucket,
): Promise<ReaderChapter[]> {
  if (!(await maySeeBook(db, userId, book))) return [];
  const at = await chapterAtLocator(db, book, locator, bucket);
  if (!at) return [];
  const bookId = book.id;

  const tripId = await currentTrip(db, userId, bookId, now);
  // Opening a chapter finishes the one before it if this trip had reached it, and any front matter or part heading passed on the
  // way back to it. Nothing earlier: jumping ahead finishes nothing.
  const passed = await db
    .select({ chapterId: readerChapters.chapterId })
    .from(bookChapters)
    .innerJoin(
      readerChapters,
      and(eq(readerChapters.chapterId, bookChapters.id), eq(readerChapters.readThroughId, tripId)),
    )
    .where(
      and(
        eq(bookChapters.bookId, bookId),
        lt(bookChapters.position, at.chapter.position),
        sql`${bookChapters.position} >= coalesce((
          SELECT max(b.position) FROM book_chapters b
          WHERE b.book_id = ${bookId} AND b.position < ${at.chapter.position} AND b.is_body = 1), 0)`,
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
  for (const p of passed) marks.push({ chapterId: p.chapterId, finishedAt: now });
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

/**
 * "Show me anyway": an open chapter's talk opens to this seat without the chapter counting as finished. A chapter that has not
 * opened is refused, and without a seat the read is not there.
 */
export async function revealChapter(
  db: Db,
  userId: string,
  readId: string,
  chapterId: string,
  now: Date,
): Promise<void> {
  const gate = await readGate(db, userId, readId);
  if (!gate?.seat || !gate.bookId || !gate.chapters.some((c) => c.chapterId === chapterId))
    throw domainErrors.notFound("Chapter not found.");
  if (!gate.isOpen(chapterId)) throw domainErrors.chapterClosed();
  const tripId = await currentTrip(db, userId, gate.bookId, now);
  await mark(
    db,
    { tripId, userId, bookId: gate.bookId },
    [{ chapterId, revealedAt: now }],
    "reveal",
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
    .select({
      chapterId: bookChapters.id,
      id: books.id,
      sourceType: books.sourceType,
      addedBy: books.addedBy,
      withdrawnBy: books.withdrawnBy,
    })
    .from(bookChapters)
    .innerJoin(books, eq(books.id, bookChapters.bookId))
    .where(and(eq(bookChapters.id, payload.chapterId), eq(bookChapters.bookId, payload.bookId)));
  if (!chapter || !(await maySeeBook(db, userId, chapter)))
    throw domainErrors.notFound("Chapter not found.");
  const at = (ms?: number) =>
    ms === undefined ? undefined : new Date(Math.min(ms, now.getTime()));
  const tripId = await currentTrip(db, userId, payload.bookId, now);
  await mark(
    db,
    { tripId, userId, bookId: payload.bookId },
    [
      {
        chapterId: chapter.chapterId,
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

/** Chapters the reader has got to on any trip through the book: reached, finished, or opened with "Show me anyway". */
export async function reachedChapterIds(db: Db, userId: string, bookId: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ chapterId: readerChapters.chapterId })
    .from(readerChapters)
    .where(and(eq(readerChapters.userId, userId), eq(readerChapters.bookId, bookId)));
  return rows.map((r) => r.chapterId);
}

/** The chapter the reader's saved position is in, and the file and progression of that position. Null before any is saved. */
export async function savedPlace(
  db: Db,
  userId: string,
  bookId: string,
): Promise<{ chapter: BookChapterRow; href: string; progression: number } | null> {
  const place = locatorPlace((await getUserBook(db, userId, bookId))?.progress);
  if (!place) return null;
  const at = chapterAt(await listChapters(db, bookId), asPosition(place));
  return at ? { chapter: at.chapter, ...place } : null;
}
