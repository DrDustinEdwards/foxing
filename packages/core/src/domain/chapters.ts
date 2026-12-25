// A book's chapter list in D1: filled from the book's stored files (or typed, for a listing), read in book order, edited by whoever
// owns the list. Ids never change, so notes, threads and reading records hang off them; a chapter in use is merged, never deleted.
import { logEvent } from "@dustinedwards/site-runtime/log";
import { readingMinutes } from "@drdustinedwards/site-helpers/text";
import { and, asc, eq, gt, or, sql } from "drizzle-orm";
import type { BookChapter, BookChapters, SetBookChaptersInput } from "@foxing/types";
import { inList, insertChunks, type Db } from "../db";
import {
  annotations,
  bookChapters,
  type ChapterSpan,
  books,
  clubMeetings,
  clubPosts,
  clubThreads,
  readChapters,
  readerChapters,
} from "../schema";
import { chapterSpans, joinSpans } from "./chapter-position";
import { extractChapters } from "./epub-chapters";
import type { ReadBookFile } from "./epub-package";
import { bookOrders } from "../repositories/bought";
import { DomainError, domainErrors } from "./errors";
import { assertAllowed } from "./word-filter";
import { bookAccess, mayOpenChapter } from "./read-gate";

export type BookChapterRow = typeof bookChapters.$inferSelect;
type BookRow = typeof books.$inferSelect;

/** The most chapters a person may type or keep in a list: a read's own limit. */
export const CHAPTER_LIMIT = 400;
// A book's own contents are kept whole up to this many: Le Morte d'Arthur has 534, and a chapter left out would leave its pages in none.
export const FILE_CHAPTER_LIMIT = 1000;
const FILL_READS = 500;

export function listChapters(db: Db, bookId: string): Promise<BookChapterRow[]> {
  return db
    .select()
    .from(bookChapters)
    .where(eq(bookChapters.bookId, bookId))
    .orderBy(asc(bookChapters.position), asc(bookChapters.id));
}

/** An English word and its space: how a length in characters becomes the words the shared reading speed counts. */
const CHARS_PER_WORD = 6;

function chapterMinutes(spans: ChapterSpan[] | null): number | null {
  const chars = spans?.reduce((sum, s) => sum + s.weight, 0) ?? 0;
  return chars > 0 ? readingMinutes(chars / CHARS_PER_WORD) : null;
}

export function toBookChapter(row: BookChapterRow): BookChapter {
  return {
    id: row.id,
    title: row.title,
    href: row.href,
    fragment: row.fragment,
    startProgression: row.startProgression,
    isBody: row.isBody,
    minutes: chapterMinutes(row.spans),
    status: row.status as BookChapter["status"],
    contentVersion: row.contentVersion,
  };
}

export const fileKey = (slug: string, path: string) => `reader/${slug}/${path}`;

/** A stored book's files, as text. */
export function storedBookReader(bucket: R2Bucket, slug: string): ReadBookFile {
  return async (path) => (await (await bucket.get(fileKey(slug, path)))?.text()) ?? null;
}

const placeKey = (c: { href: string | null; fragment: string | null }) =>
  `${c.href ?? ""}#${c.fragment ?? ""}`;

/**
 * Works a book's chapters out from its files (one read at a time) and stores them. A chapter already stored at the same place keeps
 * its id, title and body mark and has only its place and pieces set again, so running this twice changes nothing. Returns how many the file has.
 */
export async function fillChapters(db: Db, bookId: string, read: ReadBookFile): Promise<number> {
  const { chapters, readingOrder, lengths } = await extractChapters(read);
  const found = chapters.slice(0, FILE_CHAPTER_LIMIT);
  const spans = chapterSpans(found, readingOrder, lengths);
  const stored = new Map((await listChapters(db, bookId)).map((c) => [placeKey(c), c.id]));
  const now = new Date();
  const fresh = found.flatMap((c, position) =>
    stored.has(placeKey(c))
      ? []
      : [
          {
            bookId,
            position,
            title: c.title.slice(0, 300),
            href: c.href,
            fragment: c.fragment,
            startProgression: c.startProgression,
            spans: spans[position],
            isBody: c.isBody,
            createdAt: now,
            updatedAt: now,
          },
        ],
  );
  // One trip to the database for the whole book: a long one is dozens of statements.
  const writes = [
    ...insertChunks(fresh, (rows) => db.insert(bookChapters).values(rows).onConflictDoNothing()),
    ...found.flatMap((c, i) => {
      const id = stored.get(placeKey(c));
      return id
        ? [
            db
              .update(bookChapters)
              .set({ position: i, startProgression: c.startProgression, spans: spans[i] })
              .where(eq(bookChapters.id, id)),
          ]
        : [];
    }),
  ];
  if (writes.length > 0) await db.batch(writes as [(typeof writes)[number], ...typeof writes]);
  return found.length;
}

/**
 * The book's chapters, filled from its stored files the first time anyone asks. A book with no stored file has only what was typed.
 * With "if-none" the answer is empty unless this call did the filling: the caller already knows what the stored list lacks.
 */
export async function ensureChapters(
  db: Db,
  bucket: R2Bucket | undefined,
  book: Pick<BookRow, "id" | "slug" | "epubUrl">,
  when: "always" | "if-none" = "always",
): Promise<BookChapterRow[]> {
  const rows = when === "always" ? await listChapters(db, book.id) : [];
  if (rows.length > 0 || !bucket || !book.epubUrl) return rows;
  if (when === "if-none") {
    const [any] = await db
      .select({ id: bookChapters.id })
      .from(bookChapters)
      .where(eq(bookChapters.bookId, book.id))
      .limit(1);
    if (any) return [];
  }
  try {
    await fillChapters(db, book.id, storedBookReader(bucket, book.slug));
  } catch (err) {
    // Files not stored in the reader's layout: the book has no chapter list yet.
    logEvent("chapters_not_filled", { bookId: book.id, error: err }, { level: "warn" });
    return rows;
  }
  return listChapters(db, book.id);
}

/**
 * Catalog books that have a file and no chapters yet, filled a few at a time. `remaining` counts those still to do after this call;
 * `failed` lists the ones whose files could not be read, which are skipped by `after` on the next call.
 */
export async function fillCatalogChapters(
  db: Db,
  bucket: R2Bucket,
  opts: { limit: number; after?: string },
): Promise<{
  filled: { slug: string; chapters: number }[];
  failed: { slug: string; error: string }[];
  remaining: number;
  next: string | null;
}> {
  const missing = and(
    eq(books.sourceType, "catalog"),
    sql`${books.epubUrl} IS NOT NULL`,
    // Written out: inside a one-table query Drizzle drops the table from a column's name, which would tie the inner query to itself.
    sql`NOT EXISTS (SELECT 1 FROM book_chapters c WHERE c.book_id = books.id)`,
  );
  const batch = await db
    .select({ id: books.id, slug: books.slug })
    .from(books)
    .where(opts.after ? and(missing, gt(books.slug, opts.after)) : missing)
    .orderBy(asc(books.slug))
    .limit(opts.limit);
  const filled: { slug: string; chapters: number }[] = [];
  const failed: { slug: string; error: string }[] = [];
  // A request may make about a thousand reads, and a long book is several hundred files: stop taking books once half are spent.
  let reads = 0;
  let last: string | null = null;
  for (const book of batch) {
    if (reads >= FILL_READS) break;
    last = book.slug;
    const stored = storedBookReader(bucket, book.slug);
    try {
      const chapters = await fillChapters(db, book.id, (path) => (reads++, stored(path)));
      filled.push({ slug: book.slug, chapters });
    } catch (err) {
      failed.push({ slug: book.slug, error: err instanceof Error ? err.message : String(err) });
    }
  }
  const next = last;
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)` })
    .from(books)
    .where(next ? and(missing, gt(books.slug, next)) : missing);
  return { filled, failed, remaining: n, next: n > 0 ? next : null };
}

// Who may see and edit a list

export type BookKind = "classic" | "listing" | "upload" | "release";

export function bookKind(book: Pick<BookRow, "sourceType">): BookKind {
  if (book.sourceType === "catalog") return "classic";
  if (book.sourceType === "community") return "listing";
  return book.sourceType === "upload" ? "upload" : "release";
}

/** Whoever typed the listing, or owns the release or upload. Nobody edits a classic's list, or that of a book an admin withdrew. */
function mayEdit(
  book: Pick<BookRow, "sourceType" | "addedBy" | "withdrawnBy">,
  viewerId: string | null,
): boolean {
  if (bookKind(book) === "classic" || book.withdrawnBy === "admin") return false;
  return !!viewerId && book.addedBy === viewerId;
}

export async function bookChapterList(
  db: Db,
  bucket: R2Bucket | undefined,
  viewerId: string | null,
  book: BookRow,
): Promise<BookChapters> {
  // A listing's list is anyone's. Otherwise the list is as long as the book this viewer holds: a seat sees the chapters that have opened.
  const access = bookKind(book) === "listing" ? "all" : await bookAccess(db, viewerId, book);
  if (!access) throw domainErrors.notFound("Book not found.");
  const rows = (await ensureChapters(db, bucket, book)).filter((c) => mayOpenChapter(access, c.id));
  return {
    bookId: book.id,
    chapters: rows.map(toBookChapter),
    drawTitles: bookKind(book) === "release",
    canEdit: mayEdit(book, viewerId),
  };
}

const chapterInUse = (kind: BookKind) =>
  new DomainError(
    "chapter_in_use",
    kind === "release"
      ? "That chapter has notes, talk, meetings, reading records, or a place in a read, so it stays."
      : "That chapter has notes, talk, meetings, or reading records. Merge it into the one beside it instead.",
    409,
  );

const boughtText = () =>
  new DomainError("chapter_in_use", "Readers have bought this book, so its chapters stay.", 409);

async function inUse(db: Db, chapterIds: string[]): Promise<boolean> {
  if (chapterIds.length === 0) return false;
  const [row] = await db.all<{ used: number }>(sql`
    SELECT (
      EXISTS (SELECT 1 FROM ${annotations} WHERE ${inList(annotations.chapterId, chapterIds)})
      OR EXISTS (SELECT 1 FROM ${clubThreads} WHERE ${inList(clubThreads.chapterId, chapterIds)})
      OR EXISTS (SELECT 1 FROM ${readerChapters} WHERE ${inList(readerChapters.chapterId, chapterIds)})
      OR EXISTS (SELECT 1 FROM ${readChapters} WHERE ${inList(readChapters.chapterId, chapterIds)})
      OR EXISTS (SELECT 1 FROM ${clubMeetings}
        WHERE ${or(inList(clubMeetings.fromChapterId, chapterIds), inList(clubMeetings.toChapterId, chapterIds))})
    ) AS used`);
  return !!row?.used;
}

/**
 * The whole list in order: a row with an id is renamed or moved, one without is new, and `remove` is deleted. A new chapter has no
 * text, so only a listing or a release takes one (a release's stays a draft until its text arrives).
 */
export async function setChapters(
  db: Db,
  bucket: R2Bucket | undefined,
  viewerId: string,
  book: BookRow,
  input: SetBookChaptersInput,
): Promise<BookChapters> {
  if (!mayEdit(book, viewerId)) throw domainErrors.forbidden("You can't change this list.");
  const kind = bookKind(book);
  const existing = await listChapters(db, book.id);
  const byId = new Map(existing.map((c) => [c.id, c]));
  // An upload is private to its reader; a listing's or a release's chapter titles are shown to others. A title left as it was is not checked again.
  if (kind !== "upload") {
    assertAllowed(
      ...input.chapters
        .filter((c) => !c.id || byId.get(c.id)?.title !== c.title)
        .map((c) => c.title),
    );
  }
  const kept = new Set<string>();
  for (const c of input.chapters) {
    if (c.id === undefined) {
      if (kind === "upload")
        throw domainErrors.validation("An uploaded book's chapters come from its file.");
    } else if (!byId.has(c.id) || kept.has(c.id)) {
      throw domainErrors.validation("That chapter is not in this book.");
    } else kept.add(c.id);
  }
  const dropped = existing.filter((c) => !kept.has(c.id)).map((c) => c.id);
  if (dropped.some((id) => id !== input.remove))
    throw domainErrors.conflict(
      "This book has a chapter your page does not show yet. Reload the page and try again.",
    );
  if (await inUse(db, dropped)) throw chapterInUse(kind);
  if (kind === "release" && dropped.length && (await bookOrders(db, book.id)).length)
    throw boughtText();

  // What a deleted chapter covered goes to the chapter before it in the book, as a file outside the contents does. A release's
  // chapter is a file of its own, and goes with it.
  const pieces = new Map<string, ChapterSpan[]>();
  let before: BookChapterRow | null = null;
  for (const c of existing) {
    if (kept.has(c.id)) before = c;
    else if (kind !== "release" && before && c.spans?.length)
      pieces.set(before.id, joinSpans(pieces.get(before.id) ?? before.spans ?? [], c.spans));
  }

  const now = new Date();
  const writes = input.chapters.map((c, position) =>
    c.id === undefined
      ? db.insert(bookChapters).values({
          bookId: book.id,
          position,
          title: c.title,
          isBody: c.isBody ?? true,
          status: kind === "release" ? "draft" : "ready",
          createdAt: now,
          updatedAt: now,
        })
      : db
          .update(bookChapters)
          .set({
            position,
            title: c.title,
            isBody: c.isBody ?? byId.get(c.id)!.isBody,
            ...(pieces.has(c.id) ? { spans: pieces.get(c.id) } : {}),
            updatedAt: now,
          })
          .where(eq(bookChapters.id, c.id)),
  );
  const deletes = dropped.length
    ? [db.delete(bookChapters).where(inList(bookChapters.id, dropped))]
    : [];
  const all = [...deletes, ...writes];
  if (all.length > 0) await db.batch(all as [(typeof all)[number], ...typeof all]);
  const files = existing.flatMap((c) => (!kept.has(c.id) && c.href ? [c.href] : []));
  if (kind === "release" && files.length)
    await bucket?.delete(files.map((href) => fileKey(book.slug, href)));
  return bookChapterList(db, bucket, viewerId, book);
}

/**
 * Folds a chapter into the one beside it and deletes it: its notes, reading records and place in every read move to the neighbor.
 * Where a read has both chapters, the neighbor's thread takes the posts of this one's.
 */
export async function mergeChapter(
  db: Db,
  bucket: R2Bucket | undefined,
  viewerId: string,
  book: BookRow,
  chapterId: string,
  intoChapterId: string,
): Promise<BookChapters> {
  if (!mayEdit(book, viewerId)) throw domainErrors.forbidden("You can't change this list.");
  const chapters = await listChapters(db, book.id);
  const from = chapters.findIndex((c) => c.id === chapterId);
  const into = chapters.findIndex((c) => c.id === intoChapterId);
  if (from < 0 || into < 0) throw domainErrors.notFound("Chapter not found.");
  if (Math.abs(from - into) !== 1)
    throw domainErrors.validation("A chapter merges into the one just before or after it.");
  // A release keeps one file per chapter, so a merge would leave the folded one's text in none.
  if (bookKind(book) === "release")
    throw domainErrors.conflict(
      "A release's chapters are not merged. Move the text, then delete the chapter.",
    );

  // The merged chapter starts where the earlier of the two did and covers what both covered.
  const [first, second] =
    from < into ? [chapters[from], chapters[into]] : [chapters[into], chapters[from]];
  const merged = {
    href: first.href,
    fragment: first.fragment,
    startProgression: first.startProgression,
    spans: first.spans || second.spans ? joinSpans(first.spans ?? [], second.spans ?? []) : null,
    updatedAt: new Date(),
  };

  // Inner queries are written out with their own names: inside a one-table statement Drizzle drops the table from a column's name.
  const src = sql`${chapterId}`;
  const dst = sql`${intoChapterId}`;
  const twin = (column: string) =>
    sql.raw(`(SELECT gone.${column} FROM reader_chapters gone
      WHERE gone.read_through_id = reader_chapters.read_through_id AND gone.chapter_id = `);
  const earliest = (column: string) =>
    sql`min(coalesce(${sql.raw(column)}, ${twin(column)}${src})), coalesce(${twin(column)}${src}), ${sql.raw(column)}))`;
  // SQLite's max of two is null when either is: the merged chapter is finished only by a reader who finished both.
  const bothFinished = sql`max(finished_at, ${twin("finished_at")}${src}))`;
  const bothInRead = (table: string) =>
    sql`chapter_id = ${src} AND club_id IN (SELECT t.club_id FROM ${sql.raw(table)} t WHERE t.chapter_id = ${dst})`;
  await db.batch([
    db
      .update(annotations)
      .set({ chapterId: intoChapterId })
      .where(eq(annotations.chapterId, chapterId)),
    // Meetings that begin or end their run at this chapter begin or end it at the neighbor.
    db
      .update(clubMeetings)
      .set({ fromChapterId: intoChapterId })
      .where(eq(clubMeetings.fromChapterId, chapterId)),
    db
      .update(clubMeetings)
      .set({ toChapterId: intoChapterId })
      .where(eq(clubMeetings.toChapterId, chapterId)),
    // A reader with a record of both chapters keeps the earlier time they reached or revealed either, and the later of the two
    // finishes; a record of this one alone moves over.
    db
      .update(readerChapters)
      .set({
        reachedAt: earliest("reached_at"),
        finishedAt: bothFinished,
        revealedAt: earliest("revealed_at"),
      })
      .where(
        sql`chapter_id = ${dst} AND read_through_id IN (SELECT gone.read_through_id FROM reader_chapters gone WHERE gone.chapter_id = ${src})`,
      ),
    db
      .update(readerChapters)
      .set({ chapterId: intoChapterId })
      .where(
        sql`chapter_id = ${src} AND read_through_id NOT IN (SELECT kept.read_through_id FROM reader_chapters kept WHERE kept.chapter_id = ${dst})`,
      ),
    // Reads that hold both chapters: the posts move to the neighbor's thread, and this chapter's thread and place go.
    db
      .update(clubPosts)
      .set({
        threadId: sql`(SELECT keep.id FROM club_threads gone JOIN club_threads keep
          ON keep.club_id = gone.club_id AND keep.chapter_id = ${dst} WHERE gone.id = club_posts.thread_id)`,
      })
      .where(
        sql`thread_id IN (SELECT gone.id FROM club_threads gone JOIN club_threads keep
          ON keep.club_id = gone.club_id AND keep.chapter_id = ${dst} WHERE gone.chapter_id = ${src})`,
      ),
    db.delete(clubThreads).where(bothInRead("club_threads")),
    db.delete(readChapters).where(bothInRead("read_chapters")),
    // Reads that hold only this chapter: its place and thread become the neighbor's.
    db
      .update(clubThreads)
      .set({ chapterId: intoChapterId })
      .where(eq(clubThreads.chapterId, chapterId)),
    db
      .update(readChapters)
      .set({ chapterId: intoChapterId })
      .where(eq(readChapters.chapterId, chapterId)),
    db
      .update(readChapters)
      .set({
        threadId: sql`(SELECT t.id FROM club_threads t WHERE t.club_id = read_chapters.club_id AND t.chapter_id = ${dst})`,
      })
      .where(sql`chapter_id = ${dst} AND thread_id IS NULL`),
    db.delete(bookChapters).where(eq(bookChapters.id, chapterId)),
    db.update(bookChapters).set(merged).where(eq(bookChapters.id, intoChapterId)),
  ]);
  return bookChapterList(db, bucket, viewerId, book);
}
