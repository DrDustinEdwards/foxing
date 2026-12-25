// A book's chapter list in D1: filled from the book's stored files (or typed, for a listing), read in book order, edited by whoever
// owns the list. Ids never change, so notes, threads and reading records hang off them; a chapter in use is never deleted.
import { logEvent } from "@dustinedwards/site-runtime/log";
import { readingMinutes } from "@drdustinedwards/site-helpers/text";
import { asc, eq, or, sql } from "drizzle-orm";
import type { BookChapter, BookChapters, SetBookChaptersInput } from "@foxing/types";
import { inList, insertChunks, type Db } from "../db";
import {
  annotations,
  bookChapters,
  type ChapterSpan,
  books,
  clubMeetings,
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

const chapterInUse = (message: string) => new DomainError("chapter_in_use", message, 409);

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
  if (await inUse(db, dropped))
    throw chapterInUse(
      "That chapter has notes, talk, meetings, reading records, or a place in a read, so it stays.",
    );
  if (kind === "release" && dropped.length && (await bookOrders(db, book.id)).length)
    throw chapterInUse("Readers have bought this book, so its chapters stay.");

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
