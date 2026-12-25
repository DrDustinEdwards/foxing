// A release as files: the finished book as one EPUB, and what the reader needs to open its chapters.
import { toBase64 } from "@dustinedwards/site-runtime/encoding";
import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { and, eq } from "drizzle-orm";
import { ownsBook } from "../repositories/bought";
import { type Db } from "../db";
import { bookRights, books, clubMembers, clubs } from "../schema";
import { epubStream } from "./book-file";
import { fileKey, listChapters } from "./chapters";
import { domainErrors } from "./errors";
import { bookAccess, BOOK_INDEX_FILES, mayOpenChapter, seatState } from "./read-gate";
import {
  releaseEpubFiles,
  releaseFileVersion,
  releaseManifest,
  type ReleaseBookMeta,
} from "./release-epub";

import { withChapterTitle } from "./chapter-title-style";
import { ownRelease, readIndex, type Book } from "./release-books";
import { chapterBodyOf } from "./release-text";

const metaOf = (book: Book, rights: string | null): ReleaseBookMeta => ({
  identifier: `urn:foxing:release:${book.id}`,
  title: book.title,
  author: book.author,
  language: book.language,
  description: book.description,
  rights,
  modified: book.updatedAt,
});

const fileTitle = (book: Book) =>
  book.title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "book";

type Chapter = Awaited<ReturnType<typeof listChapters>>[number];

const readyChapters = async (db: Db, bookId: string) =>
  (await listChapters(db, bookId)).filter((c) => c.status === "ready" && c.href);

/** These chapters as one EPUB, packed as it streams, each with its title drawn above its text. `version` changes when the file would. */
async function packed(db: Db, bucket: R2Bucket, book: Book, chapters: Chapter[]) {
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
    body: () =>
      epubStream(
        releaseEpubFiles(
          metaOf(book, rights?.statement ?? null),
          chapters.map((c) => ({
            id: c.id,
            title: c.title,
            read: async () => {
              const text = await (await stored(c.href!))?.text();
              return text === undefined ? null : withChapterTitle(text, c.title);
            },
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

/** Whether this person bought the book, or holds a seat in a read of it that its writer leads: the seats the gate counts (bookAccess). */
async function hasFile(db: Db, book: Book, userId: string): Promise<boolean> {
  if (await ownsBook(db, book.id, userId)) return true;
  if (!book.addedBy) return false;
  const seats = await db
    .select({ read: clubs, status: clubMembers.status, role: clubMembers.role })
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .where(
      and(
        eq(clubMembers.userId, userId),
        eq(clubs.currentBookId, book.id),
        eq(clubs.creatorId, book.addedBy),
      ),
    );
  return seats.some((s) => seatState(s.read, s).seat);
}

/**
 * The finished book as one EPUB: for its writer at any time, and for a seat once every chapter of their read has opened. It is also the
 * file that goes to print.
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
  // The writer's own copy is theirs for as long as the files are kept, an admin's withdrawal included; a seat asks the gate.
  const access = book && (book.addedBy === viewerId ? "all" : await bookAccess(db, viewerId, book));
  const chapters = book ? await readyChapters(db, book.id) : [];
  if (!book || !access || !chapters.every((c) => mayOpenChapter(access, c.id)))
    throw domainErrors.notFound("Release not found.");
  // What a writer's page opens, to members or to anyone, is read here: the file is what the writer sells.
  if (book.addedBy !== viewerId && !(await hasFile(db, book, viewerId)))
    throw domainErrors.notFound("Release not found.");
  if (chapters.length === 0)
    throw domainErrors.conflict(
      book.withdrawnAt ? "This release's text is no longer kept." : "No chapter is ready yet.",
    );
  return {
    ...(await packed(db, bucket, book, chapters)),
    filename: `${fileTitle(book)}.epub`,
  };
}

/**
 * The writer's own text, drafts and all, as one HTML page that a browser or a word processor opens: each chapter under its title, its
 * pictures inside the page. Streamed a chapter at a time.
 */
export async function releaseText(db: Db, bucket: R2Bucket, userId: string, bookId: string) {
  const book = await ownRelease(db, userId, bookId);
  const [chapters, index] = await Promise.all([
    listChapters(db, book.id),
    readIndex(bucket, book.slug),
  ]);
  const types = new Map(index.resources.map((r) => [r.path, r.type]));
  async function* parts() {
    yield `<!DOCTYPE html>\n<html lang="${escapeHtml(book.language)}">\n<head><meta charset="utf-8"><title>${escapeHtml(book.title)}</title></head>\n<body>\n<h1>${escapeHtml(book.title)}</h1>\n<p>${escapeHtml(book.author)}</p>\n`;
    for (const c of chapters) {
      const stored = c.href ? await bucket.get(fileKey(book.slug, c.href)) : null;
      let html = stored ? chapterBodyOf(await stored.text()) : "";
      for (const [src, path] of new Map(
        [...html.matchAll(/ src="(res\/[^"]+)"/g)].map((m) => [m[1], decodeURI(m[1])]),
      )) {
        const picture = await bucket.get(fileKey(book.slug, path));
        if (picture)
          html = html.replaceAll(
            ` src="${src}"`,
            ` src="data:${types.get(path) ?? "image/jpeg"};base64,${toBase64(new Uint8Array(await picture.arrayBuffer()))}"`,
          );
      }
      yield `<h2>${escapeHtml(c.title)}${c.status === "draft" ? " (draft)" : ""}</h2>\n${html}\n`;
    }
    yield "</body>\n</html>\n";
  }
  const text = parts();
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await text.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
  });
  return { body, filename: `${fileTitle(book)}.html` };
}

/**
 * The book file a phone reads: the chapters the gate opens to this viewer, as one EPUB, so a seat's book is as long there as on the
 * web. Its version changes when a chapter opens, is rewritten or renamed, and the phone takes the file again. Null when none is theirs.
 */
export async function releaseBookFile(db: Db, bucket: R2Bucket, viewerId: string, book: Book) {
  const access = await bookAccess(db, viewerId, book);
  const chapters = access
    ? (await readyChapters(db, book.id)).filter((c) => mayOpenChapter(access, c.id))
    : [];
  return chapters.length > 0 ? packed(db, bucket, book, chapters) : null;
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
