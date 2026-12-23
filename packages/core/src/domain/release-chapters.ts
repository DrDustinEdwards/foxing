// A release's chapters: one stored file each, typed, sent as a Word file or split from an imported EPUB.
import type * as W from "@foxing/types";
import { and, count, eq, inArray, isNotNull, lte, max } from "drizzle-orm";
import { nanoid } from "nanoid";
import { chunked, rowsPerInsert, type Db } from "../db";
import { bookOrders } from "../repositories/bought";
import { annotations, bookChapters, books, clubMembers, clubs, readChapters } from "../schema";
import { CHAPTER_LIMIT, toBookChapter } from "./chapters";
import { bookFileText } from "./epub-chapters";
import { DomainError, domainErrors } from "./errors";
import { placeChapterIds, splitEpub } from "./release-import";
import { chapterBody, chapterBodyOf, chapterDocument, type ChapterSource } from "./release-text";
import { BookFileError, UNREADABLE } from "./zip";

import {
  chapterPath,
  editableRelease,
  fileKey,
  getRelease,
  type ReleaseIndex,
} from "./release-books";

const IMPORT_UNPACKED_MAX_BYTES = 40 * 1024 * 1024;
const IMPORT_RESOURCE_LIMIT = 500;

const IMPORT_FILE = "import.epub";

/** A release's chapter is one whole file. */
const wholeFile = (chapterId: string, document: string) => [
  { href: chapterPath(chapterId), from: 0, to: 1, weight: bookFileText(document).length },
];

const writeIndex = (bucket: R2Bucket, slug: string, index: ReleaseIndex) =>
  bucket.put(fileKey(slug, "index.json"), JSON.stringify(index));

/** Whether the chapter has opened in a published read: such a chapter never closes again. */
async function hasOpened(db: Db, chapterId: string): Promise<boolean> {
  const [open] = await db
    .select({ clubId: readChapters.clubId })
    .from(readChapters)
    .innerJoin(clubs, eq(clubs.id, readChapters.clubId))
    .where(
      and(
        eq(readChapters.chapterId, chapterId),
        isNotNull(clubs.publishedAt),
        lte(readChapters.opensAt, new Date()),
      ),
    )
    .limit(1);
  return !!open;
}

/**
 * Notes on a rewritten chapter are placed again by the words they quote. One whose words are gone loses its place in the text and
 * stays on the chapter page.
 */
async function reanchorNotes(db: Db, chapterId: string, document: string): Promise<void> {
  const notes = await db
    .select({ id: annotations.id, locator: annotations.locator, quote: annotations.selectedText })
    .from(annotations)
    .where(and(eq(annotations.chapterId, chapterId), isNotNull(annotations.locator)));
  if (notes.length === 0) return;
  const text = bookFileText(document);
  for (const note of notes) {
    const quote = note.quote?.replace(/\s+/g, " ").trim();
    const at = quote ? text.indexOf(quote) : -1;
    const locator =
      at < 0
        ? null
        : { ...note.locator, locations: { progression: text.length ? at / text.length : 0 } };
    await db.update(annotations).set({ locator }).where(eq(annotations.id, note.id));
  }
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

  const { body } = await chapterBody(input.source);
  const document = chapterDocument({ title: input.title, language: book.language, body });
  const now = new Date();
  const readyAt = input.status === "ready" ? (existing?.readyAt ?? now) : null;

  let chapter: typeof existing & {};
  if (existing) {
    await bucket.put(fileKey(book.slug, chapterPath(existing.id)), document);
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
    await reanchorNotes(db, existing.id, document);
  } else {
    const [{ n, last }] = await db
      .select({ n: count(), last: max(bookChapters.position) })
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
        position: (last ?? 0) + 1,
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
  const coLeads = async () =>
    found.book.withdrawnBy !== "admin" &&
    (
      await db
        .select({ userId: clubMembers.userId })
        .from(clubMembers)
        .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
        .where(
          and(
            eq(clubs.currentBookId, bookId),
            // Not a read of the book that someone else leads: its leaders read what the writer's page opens to them.
            eq(clubs.creatorId, found.book.addedBy ?? ""),
            eq(clubMembers.userId, viewerId),
            eq(clubMembers.status, "active"),
            inArray(clubMembers.role, ["owner", "moderator"]),
          ),
        )
        .limit(1)
    ).length > 0;
  if (!found || !(found.book.addedBy === viewerId || (await coLeads())))
    throw domainErrors.notFound("Chapter not found.");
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
    .set({ fileStatus: "preparing", fileProblem: null })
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

export async function runReleaseImport(db: Db, bucket: R2Bucket, bookId: string): Promise<void> {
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

    const ids = imported.chapters.map(() => nanoid());
    const documents = imported.chapters.map((c) => placeChapterIds(c.document, ids));
    const files: [string, string | Uint8Array][] = [
      ...documents.map((d, i): [string, string] => [chapterPath(ids[i]), d]),
      ...imported.resources,
    ];
    for (let i = 0; i < files.length; i += 8)
      await Promise.all(
        files.slice(i, i + 8).map(([path, body]) => {
          written.push(fileKey(book.slug, path));
          return bucket.put(fileKey(book.slug, path), body);
        }),
      );
    await writeIndex(bucket, book.slug, {
      resources: [...imported.resourceTypes].map(([path, type]) => ({ path, type })),
      coverPath: imported.coverPath,
    });
    const now = new Date();
    const rows = imported.chapters.map((c, i) => ({
      id: ids[i],
      bookId: book.id,
      position: i + 1,
      title: c.title.slice(0, 200),
      href: chapterPath(ids[i]),
      spans: wholeFile(ids[i], documents[i]),
      isBody: c.isBody,
      status: "ready",
      readyAt: now,
    }));
    for (const some of chunked(rows, rowsPerInsert(14))) await db.insert(bookChapters).values(some);
    await db
      .update(books)
      .set({ fileStatus: "ready", fileProblem: null, updatedAt: now })
      .where(eq(books.id, book.id));
  } catch (err) {
    if (written.length) await bucket.delete(written);
    await db.delete(bookChapters).where(eq(bookChapters.bookId, book.id));
    await db
      .update(books)
      .set({ fileStatus: "failed", fileProblem: importProblem(err) })
      .where(eq(books.id, book.id));
  }
  await bucket.delete(source);
}
