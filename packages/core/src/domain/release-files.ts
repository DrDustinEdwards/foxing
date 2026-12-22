// A release as files: the finished book as one EPUB, and what the reader needs to open its chapters.
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { type Db } from "../db";
import { bookChapters, bookRights, books, clubMembers, clubs, readChapters } from "../schema";
import { epubStream } from "./book-file";
import { listChapters } from "./chapters";
import { domainErrors } from "./errors";
import {
  releaseEpubFiles,
  releaseFileVersion,
  releaseManifest,
  type ReleaseBookMeta,
} from "./release-epub";

import { fileKey, readIndex, type Book } from "./release-books";

/** Every reader in a published read of the book whose chapters have all opened holds the whole text, so may take it as one file. */
async function seatHoldsWholeRelease(db: Db, userId: string, book: Book): Promise<boolean> {
  if (book.withdrawnBy === "admin") return false;
  const now = Date.now();
  const [seat] = await db
    .select({ clubId: clubs.id })
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .where(
      and(
        eq(clubMembers.userId, userId),
        inArray(clubMembers.status, ["active", "past_due"]),
        eq(clubs.currentBookId, book.id),
        isNotNull(clubs.publishedAt),
        isNull(clubs.cancelledAt),
        sql`exists (select 1 from ${readChapters} where ${readChapters.clubId} = ${clubs.id})`,
        sql`not exists (
          select 1 from ${readChapters}
          inner join ${bookChapters} on ${bookChapters.id} = ${readChapters.chapterId}
          where ${readChapters.clubId} = ${clubs.id}
            and (${readChapters.opensAt} is null or ${readChapters.opensAt} > ${now} or ${bookChapters.status} <> 'ready')
        )`,
        // A ready chapter the read has not taken up is not theirs yet either.
        sql`not exists (
          select 1 from ${bookChapters}
          where ${bookChapters.bookId} = ${book.id} and ${bookChapters.status} = 'ready' and ${bookChapters.href} is not null
            and ${bookChapters.id} not in (select ${readChapters.chapterId} from ${readChapters} where ${readChapters.clubId} = ${clubs.id})
        )`,
      ),
    )
    .limit(1);
  return !!seat;
}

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
  if (!book || !(book.addedBy === viewerId || (await seatHoldsWholeRelease(db, viewerId, book))))
    throw domainErrors.notFound("Release not found.");
  const chapters = (await listChapters(db, book.id)).filter((c) => c.status === "ready" && c.href);
  if (chapters.length === 0) throw domainErrors.conflict("No chapter is ready yet.");
  const [[rights], index] = await Promise.all([
    db.select().from(bookRights).where(eq(bookRights.bookId, book.id)),
    readIndex(bucket, book.slug),
  ]);
  const stored = (path: string) => bucket.get(fileKey(book.slug, path));
  return {
    version: releaseFileVersion([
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
 * The web reader's manifest and position list for the chapters this viewer may open, in book order. The gate names the chapters; a
 * viewer with three open chapters gets a book of three.
 */
export async function releaseReaderFiles(
  db: Db,
  bucket: R2Bucket,
  bookId: string,
  openChapterIds: ReadonlySet<string> | "all",
) {
  const [book] = await db
    .select()
    .from(books)
    .where(and(eq(books.id, bookId), eq(books.sourceType, "release")));
  if (!book) return null;
  const [chapters, index] = await Promise.all([
    listChapters(db, book.id),
    readIndex(bucket, book.slug),
  ]);
  const chars = (c: (typeof chapters)[number]) =>
    (c.spans ?? []).reduce((sum, span) => sum + span.weight, 0);
  const open = chapters.filter(
    (c) => c.status === "ready" && c.href && (openChapterIds === "all" || openChapterIds.has(c.id)),
  );
  return {
    ...releaseManifest(
      metaOf(book, null),
      open.map((c) => ({ id: c.id, title: c.title, chars: chars(c) })),
      index.resources,
    ),
    version: releaseFileVersion(open),
  };
}
