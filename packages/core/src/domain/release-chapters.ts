// A release's chapters: one stored file each, typed, sent as a Word file or split from an imported EPUB.
import type * as W from "@foxing/types";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { and, count, eq, isNotNull, lte, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { chunked, insertChunks, type Db } from "../db";
import { bookOrders } from "../repositories/bought";
import { annotations, bookChapters, books, chapterDigests, clubs, readChapters } from "../schema";
import { CHAPTER_LIMIT, fileKey, toBookChapter } from "./chapters";
import { bookFileText } from "./epub-chapters";
import { DomainError, domainErrors } from "./errors";
import { bookAccess } from "./read-gate";
import { chapterPath } from "./release-epub";
import { placeChapterIds, splitEpub } from "./release-import";
import { chapterBody, chapterBodyOf, chapterDocument, type ChapterSource } from "./release-text";
import { assertAllowed } from "./word-filter";
import { BookFileError, UNREADABLE } from "./zip";

import { editableRelease, getRelease, type ReleaseIndex } from "./release-books";

const IMPORT_UNPACKED_MAX_BYTES = 40 * 1024 * 1024;
const IMPORT_RESOURCE_LIMIT = 500;

const IMPORT_FILE = "import.epub";

/** A release's chapter is one whole file. */
const wholeFile = (chapterId: string, document: string) => [
  { href: chapterPath(chapterId), from: 0, to: 1, weight: bookFileText(document).length },
];

/** Whether the chapter has opened in a published read, a self-paced one opening them all: such a chapter never closes again. */
async function hasOpened(db: Db, chapterId: string): Promise<boolean> {
  const [open] = await db
    .select({ clubId: readChapters.clubId })
    .from(readChapters)
    .innerJoin(clubs, eq(clubs.id, readChapters.clubId))
    .where(
      and(
        eq(readChapters.chapterId, chapterId),
        isNotNull(clubs.publishedAt),
        or(eq(clubs.selfPaced, true), lte(readChapters.opensAt, new Date())),
      ),
    )
    .limit(1);
  return !!open;
}

/**
 * Notes on a chapter whose text changed are placed again by the words they quote. One whose words are gone loses its place in the
 * text and stays on the chapter page; one that quotes nothing, a bookmark, stays as far down the chapter as it was.
 */
async function reanchorNotes(db: Db, chapterId: string, text: string): Promise<void> {
  const notes = await db
    .select({ id: annotations.id, locator: annotations.locator, quote: annotations.selectedText })
    .from(annotations)
    .where(
      and(
        eq(annotations.chapterId, chapterId),
        isNotNull(annotations.locator),
        isNotNull(annotations.selectedText),
      ),
    );
  const moves = notes.flatMap(({ id, locator, quote }) => {
    const words = quote?.replace(/\s+/g, " ").trim();
    if (!words) return [];
    const at = text.indexOf(words);
    const moved =
      at < 0 || !locator ? null : { ...locator, locations: { progression: at / text.length } };
    // Marked as changed, so a phone that holds the note takes its new place.
    return db
      .update(annotations)
      .set({ locator: moved, updatedAt: new Date() })
      .where(eq(annotations.id, id));
  });
  // A much-quoted chapter has thousands of notes: a hundred statements a trip.
  for (const some of chunked(moves, 100))
    await db.batch(some as [(typeof moves)[number], ...typeof moves]);
}

export interface PutReleaseChapter {
  /** Omitted adds a chapter at the end; given, replaces that chapter's text. */
  chapterId?: string;
  title: string;
  status: "draft" | "ready";
  source: ChapterSource;
}

/** The one way a chapter's text comes in. Replacing keeps the chapter's id and raises its version. */
export async function putReleaseChapter(
  db: Db,
  bucket: R2Bucket,
  userId: string,
  bookId: string,
  input: PutReleaseChapter,
): Promise<W.BookChapter> {
  const book = await editableRelease(db, userId, bookId);
  if (book.fileStatus === "preparing")
    throw new DomainError("file_preparing", "This release's file is still being read.", 409);
  const existing = input.chapterId
    ? (
        await db
          .select()
          .from(bookChapters)
          .where(and(eq(bookChapters.id, input.chapterId), eq(bookChapters.bookId, book.id)))
      )[0]
    : undefined;
  if (input.chapterId && !existing) throw domainErrors.notFound("Chapter not found.");
  if (
    existing?.status === "ready" &&
    input.status === "draft" &&
    ((await hasOpened(db, existing.id)) || (await bookOrders(db, book.id)).length > 0)
  )
    throw new DomainError(
      "chapter_in_use",
      "Readers already have this chapter, so it can't go back to a draft.",
      409,
    );

  assertAllowed(input.title);
  const body = await chapterBody(input.source);
  const document = chapterDocument({ title: input.title, language: book.language, body });
  const now = new Date();
  const readyAt = input.status === "ready" ? (existing?.readyAt ?? now) : null;

  let chapter: typeof existing & {};
  if (existing) {
    const file = fileKey(book.slug, chapterPath(existing.id));
    const before = await (await bucket.get(file))?.text();
    await bucket.put(file, document);
    [chapter] = await db
      .update(bookChapters)
      .set({
        title: input.title,
        status: input.status,
        readyAt,
        href: chapterPath(existing.id),
        spans: wholeFile(existing.id, document),
        contentVersion: existing.contentVersion + 1,
        updatedAt: now,
      })
      .where(eq(bookChapters.id, existing.id))
      .returning();
    const text = bookFileText(document);
    if (before === undefined || bookFileText(before) !== text) {
      await reanchorNotes(db, existing.id, text);
      await db.delete(chapterDigests).where(eq(chapterDigests.chapterId, existing.id)); // it told of the old text
    }
  } else {
    const [{ n }] = await db
      .select({ n: count() })
      .from(bookChapters)
      .where(eq(bookChapters.bookId, book.id));
    if (n >= CHAPTER_LIMIT)
      throw domainErrors.conflict(`A release holds ${CHAPTER_LIMIT} chapters.`);
    const id = nanoid();
    await bucket.put(fileKey(book.slug, chapterPath(id)), document); // the file first: a row never points at nothing
    [chapter] = await db
      .insert(bookChapters)
      .values({
        id,
        bookId: book.id,
        // Worked out as it is written, so two sent together are not given one place.
        position: sql`(SELECT coalesce(max(position), 0) + 1 FROM book_chapters WHERE book_id = ${book.id})`,
        title: input.title,
        href: chapterPath(id),
        spans: wholeFile(id, document),
        status: input.status,
        readyAt,
      })
      .returning();
  }
  await db.update(books).set({ updatedAt: now }).where(eq(books.id, book.id));
  return toBookChapter(chapter);
}

/** The owner, and the co-leaders of a read of the book, who may see text that has not opened. */
export async function releaseChapterText(
  db: Db,
  bucket: R2Bucket,
  viewerId: string,
  bookId: string,
  chapterId: string,
): Promise<W.ReleaseChapterText> {
  const [found] = await db
    .select({ chapter: bookChapters, book: books })
    .from(bookChapters)
    .innerJoin(books, eq(books.id, bookChapters.bookId))
    .where(
      and(
        eq(bookChapters.id, chapterId),
        eq(bookChapters.bookId, bookId),
        eq(books.sourceType, "release"),
      ),
    );
  // The gate gives all of a release to its writer and to whoever leads the writer's own read of it, and to nobody else.
  const theirs =
    found?.book.addedBy === viewerId ||
    (!!found && (await bookAccess(db, viewerId, found.book)) === "all");
  if (!theirs) throw domainErrors.notFound("Chapter not found.");
  const stored = found.chapter.href
    ? await bucket.get(fileKey(found.book.slug, found.chapter.href))
    : null;
  if (!stored) throw domainErrors.notFound("This chapter's text is no longer kept.");
  return { chapter: toBookChapter(found.chapter), html: chapterBodyOf(await stored.text()) };
}

/**
 * Takes an EPUB into an empty release: the file is kept and the release marked `preparing`, and the returned job splits it into
 * chapters. The caller runs the job after answering (waitUntil); it records its own failure for the writer to read.
 */
export async function startReleaseImport(
  db: Db,
  bucket: R2Bucket,
  userId: string,
  bookId: string,
  bytes: ArrayBuffer,
): Promise<{ release: W.ReleasePage; job: () => Promise<void> }> {
  const book = await editableRelease(db, userId, bookId);
  if (book.fileStatus === "preparing")
    throw new DomainError("file_preparing", "This release's file is still being read.", 409);
  const [{ n }] = await db
    .select({ n: count() })
    .from(bookChapters)
    .where(eq(bookChapters.bookId, book.id));
  if (n > 0)
    throw domainErrors.conflict("A file can be brought into a release that has no chapters yet.");
  await bucket.put(fileKey(book.slug, IMPORT_FILE), bytes);
  await db
    .update(books)
    .set({ fileStatus: "preparing", fileProblem: null, updatedAt: new Date() })
    .where(eq(books.id, book.id));
  return {
    release: await getRelease(db, userId, bookId),
    job: () => runReleaseImport(db, bucket, book.id),
  };
}

function importProblem(err: unknown): string {
  if (err instanceof DomainError) return err.message;
  if (err instanceof ImportRefused) return err.message;
  return err instanceof BookFileError ? err.message : UNREADABLE;
}

class ImportRefused extends Error {}

async function runReleaseImport(db: Db, bucket: R2Bucket, bookId: string): Promise<void> {
  const [book] = await db.select().from(books).where(eq(books.id, bookId));
  if (!book || book.fileStatus !== "preparing") return;
  const source = fileKey(book.slug, IMPORT_FILE);
  const written: string[] = [];
  try {
    const stored = await bucket.get(source);
    if (!stored) throw new ImportRefused("The file did not arrive. Send it again.");
    const imported = await splitEpub(await stored.arrayBuffer(), IMPORT_UNPACKED_MAX_BYTES);
    if (imported.chapters.length > CHAPTER_LIMIT)
      throw new ImportRefused(`That book has more than ${CHAPTER_LIMIT} chapters.`);
    if (imported.resources.size > IMPORT_RESOURCE_LIMIT)
      throw new ImportRefused(
        `That book has more than ${IMPORT_RESOURCE_LIMIT} pictures and fonts.`,
      );

    const titles = imported.chapters.map((c) => c.title.slice(0, 200));
    assertAllowed(...titles);
    const ids = imported.chapters.map(() => nanoid());
    const documents = imported.chapters.map((c) => placeChapterIds(c.document, ids));
    const index: ReleaseIndex = {
      resources: [...imported.resourceTypes].map(([path, type]) => ({ path, type })),
      coverPath: imported.coverPath,
    };
    const files: [string, string | Uint8Array][] = [
      ...documents.map((d, i): [string, string] => [chapterPath(ids[i]), d]),
      ...imported.resources,
      ["index.json", JSON.stringify(index)],
    ];
    for (let i = 0; i < files.length; i += 8)
      await Promise.all(
        files.slice(i, i + 8).map(([path, body]) => {
          written.push(fileKey(book.slug, path));
          return bucket.put(fileKey(book.slug, path), body);
        }),
      );
    const now = new Date();
    const rows = imported.chapters.map((c, i) => ({
      id: ids[i],
      bookId: book.id,
      position: i + 1,
      title: titles[i],
      href: chapterPath(ids[i]),
      spans: wholeFile(ids[i], documents[i]),
      isBody: c.isBody,
      status: "ready",
      readyAt: now,
    }));
    for (const insert of insertChunks(rows, (some) => db.insert(bookChapters).values(some)))
      await insert;
    await db
      .update(books)
      .set({ fileStatus: "ready", fileProblem: null, updatedAt: now })
      .where(eq(books.id, book.id));
  } catch (err) {
    if (!(err instanceof ImportRefused || err instanceof BookFileError))
      logEvent("release_import_failed", { bookId, error: err }, { level: "error" });
    if (written.length) await bucket.delete(written);
    await db.delete(bookChapters).where(eq(bookChapters.bookId, book.id));
    await db
      .update(books)
      .set({ fileStatus: "failed", fileProblem: importProblem(err) })
      .where(eq(books.id, book.id));
  }
  await bucket.delete(source);
}
