// A release as files: the finished book as one EPUB, and what the reader needs to open its chapters.
import { and, eq } from "drizzle-orm";
import { type Db } from "../db";
import { bookRights, books } from "../schema";
import { epubStream } from "./book-file";
import { listChapters } from "./chapters";
import { domainErrors } from "./errors";
import { bookAccess, BOOK_INDEX_FILES, mayOpenChapter } from "./read-gate";
import {
  releaseEpubFiles,
  releaseFileVersion,
  releaseManifest,
  type ReleaseBookMeta,
} from "./release-epub";

import { fileKey, readIndex, type Book } from "./release-books";

const metaOf = (book: Book, rights: string | null): ReleaseBookMeta => ({
  identifier: `urn:foxing:release:${book.id}`,
  title: book.title,
  author: book.author,
  language: book.language,
  description: book.description,
  rights,
  modified: book.updatedAt,
});

/**
 * The finished book as one EPUB, packed from the ready chapters as it streams: for its writer at any time, and for a seat once every
 * chapter of their read has opened. It is also the file that goes to print. `version` changes when the book does.
 */
export async function releaseEpub(
  db: Db,
  bucket: R2Bucket,
  viewerId: string,
  bookId: string,
): Promise<{ body: () => ReadableStream<Uint8Array>; version: string; filename: string }> {
  const [book] = await db
    .select()
    .from(books)
    .where(and(eq(books.id, bookId), eq(books.sourceType, "release")));
  // The writer's own copy stays theirs whatever else happens to the book; a seat asks the gate.
  const access = book && (book.addedBy === viewerId ? "all" : await bookAccess(db, viewerId, book));
  const chapters = book
    ? (await listChapters(db, book.id)).filter((c) => c.status === "ready" && c.href)
    : [];
  if (!book || !access || !chapters.every((c) => mayOpenChapter(access, c.id)))
    throw domainErrors.notFound("Release not found.");
  if (chapters.length === 0) throw domainErrors.conflict("No chapter is ready yet.");
  const [[rights], index] = await Promise.all([
    db.select().from(bookRights).where(eq(bookRights.bookId, book.id)),
    readIndex(bucket, book.slug),
  ]);
  const stored = (path: string) => bucket.get(fileKey(book.slug, path));
  return {
    version: await releaseFileVersion([
      ...chapters,
      { id: "book", contentVersion: book.updatedAt.getTime() },
    ]),
    filename: `${book.title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "book"}.epub`,
    body: () =>
      epubStream(
        releaseEpubFiles(
          metaOf(book, rights?.statement ?? null),
          chapters.map((c) => ({
            id: c.id,
            title: c.title,
            isBody: c.isBody,
            read: async () => (await (await stored(c.href!))?.text()) ?? null,
          })),
          index.resources.map((r) => ({
            ...r,
            open: async () => ((await stored(r.path))?.body as ReadableStream<Uint8Array>) ?? null,
          })),
          index.coverPath,
        ),
      ),
  };
}

/**
 * The web reader's manifest or position list, as text, for the chapters this viewer may open, in book order: a seat with three open
 * chapters gets a book of three. A release stores neither file; both are made here from the chapter rows. Null when the path is not
 * one of the two or the book is not theirs to open.
 */
export async function releaseIndexFile(
  db: Db,
  bucket: R2Bucket,
  viewerId: string | null,
  slug: string,
  path: string,
): Promise<string | null> {
  if (!BOOK_INDEX_FILES.has(path)) return null;
  const [book] = await db
    .select()
    .from(books)
    .where(and(eq(books.slug, slug), eq(books.sourceType, "release")));
  const access = book ? await bookAccess(db, viewerId, book) : null;
  if (!book || !access) return null;
  const [chapters, index] = await Promise.all([
    listChapters(db, book.id),
    readIndex(bucket, book.slug),
  ]);
  const files = releaseManifest(
    metaOf(book, null),
    chapters
      .filter((c) => c.status === "ready" && c.href && mayOpenChapter(access, c.id))
      .map((c) => ({
        id: c.id,
        title: c.title,
        chars: (c.spans ?? []).reduce((sum, span) => sum + span.weight, 0),
      })),
    index.resources,
  );
  return JSON.stringify(path === "manifest.json" ? files.manifest : files.positionList);
}
