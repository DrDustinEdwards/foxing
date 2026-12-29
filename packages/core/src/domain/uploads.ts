// A reader's own DRM-free EPUB or Kindle book: the file is stored as it came (R2 reader/<slug>/), then unpacked beside itself in the background.
// It is a source_type 'upload' book that only its uploader can open. Catalog reads are scoped to source_type 'catalog', and
// every other read that shows a book to somebody carries `visibleTo` (repositories/catalog/books.ts). It has no epub_url until its
// files are ready, so nothing can open it before.
import { errorMessage, logEvent } from "@dustinedwards/site-runtime/log";
import { UPLOAD_MAX_BYTES, UPLOAD_STORAGE_BYTES, UPLOAD_TOO_BIG } from "@foxing/types";
import type * as W from "@foxing/types";
import { and, asc, eq, lt, sql } from "drizzle-orm";
import { inList, type Db } from "../db";
import * as libraryRepo from "../repositories/library";
import { bookChapters, books } from "../schema";
import { DAY_MS } from "../time";
import { fillChapters, storedBookReader } from "./chapters";
import { unpackBook } from "./book-open";
import { HELD_BYTES, ORIGINAL_FILE, type ExplodeResult, type PutFile } from "./epub-explode";
import { DomainError, domainErrors } from "./errors";
import { bookSlug } from "./text";
import { BookFileError, UNREADABLE, type ZipSource } from "./zip";

const PUTS_AT_ONCE = 6; // Cloudflare's limit on open connections
// A run holds its book this long from the row's updated_at; past it, the run is dead and the sweep starts the book again.
const HOLD_MS = 4.5 * 60_000;
const GIVE_UP_MS = 60 * 60_000;
const SWEEP_BOOKS = 5;

/** Storage failed, not the book: the sweep tries again. */
class StorageError extends Error {}
const storage = <T>(work: Promise<T>): Promise<T> =>
  work.catch((err: unknown) => {
    throw new StorageError(errorMessage(err));
  });

/** Refuses when the reader's uploads and `more` bytes take more than their room. */
async function holdToRoom(db: Db, userId: string, more = 0): Promise<void> {
  const [{ used }] = await db
    .select({ used: sql<number>`coalesce(sum(${books.fileBytes}), 0)` })
    .from(books)
    .where(uploadsOf(userId));
  if (used + more > UPLOAD_STORAGE_BYTES)
    throw domainErrors.conflict(
      `Your own books can take ${UPLOAD_STORAGE_BYTES / 1024 ** 3} GB, and this one would go past it. Remove one first.`,
    );
}

/** Stores the file as it arrives and lists the book as preparing; `unpackUpload` does the rest. `size` is the body's exact length. */
export async function addUpload(
  db: Db,
  bucket: R2Bucket,
  userId: string,
  file: { size: number; body: ReadableStream<Uint8Array> },
): Promise<W.UploadItem> {
  if (file.size > UPLOAD_MAX_BYTES) throw domainErrors.validation(UPLOAD_TOO_BIG);
  await holdToRoom(db, userId, file.size);

  const slug = bookSlug("u");
  await bucket.put(
    `reader/${slug}/${ORIGINAL_FILE}`,
    file.body.pipeThrough(new FixedLengthStream(file.size)),
  );
  let book: { id: string; createdAt: Date } | undefined;
  try {
    [book] = await db
      .insert(books)
      .values({
        title: "Your upload",
        author: "Unknown author",
        slug,
        source: "upload",
        sourceType: "upload",
        language: "en",
        addedBy: userId,
        fileStatus: "preparing",
        fileBytes: file.size,
      })
      .returning({ id: books.id, createdAt: books.createdAt });
    // Again with the row written: two uploads sent at once both pass the first look.
    await holdToRoom(db, userId);
    await libraryRepo.upsertStatus(db, userId, book.id, "reading"); // no feed event: the book is private
  } catch (err) {
    if (book) await db.delete(books).where(eq(books.id, book.id));
    await deleteFiles(bucket, slug); // no half-stored book
    throw err;
  }
  return {
    bookId: book.id,
    slug,
    title: null,
    status: "preparing",
    problem: null,
    aiAllowed: false,
    createdAt: book.createdAt.getTime(),
  };
}

/** Unpacks a stored upload and marks it ready, or failed with what is wrong with it. Throws when storage failed: the sweep retries. */
export async function unpackUpload(db: Db, bucket: R2Bucket, bookId: string): Promise<void> {
  const [book] = await db
    .select({ slug: books.slug, addedBy: books.addedBy, fileBytes: books.fileBytes })
    .from(books)
    .where(and(eq(books.id, bookId), eq(books.fileStatus, "preparing")));
  if (!book) return;
  let manifest: ExplodeResult["manifest"];
  let fileBytes: number;
  try {
    ({ manifest, fileBytes } = await writeBookFiles(bucket, `reader/${book.slug}`));
  } catch (err) {
    if (await clearIfRemoved(db, bucket, bookId, book.slug)) return;
    if (err instanceof StorageError) throw err;
    logEvent("upload_refused", { book_id: bookId, error: err }, { level: "warn" });
    // Anything else a parser throws means the file is malformed.
    await failUpload(db, bucket, bookId, err instanceof BookFileError ? err.message : UNREADABLE);
    return;
  }
  // The files made from it count too, and are known only now: a small file can unpack past the reader's room.
  const full = await holdToRoom(db, book.addedBy ?? "", fileBytes - (book.fileBytes ?? 0)).then(
    () => null,
    (err: unknown) => {
      if (!(err instanceof DomainError)) throw err;
      return err.message;
    },
  );
  if (full) return failUpload(db, bucket, bookId, full);
  // The chapters come from the stored, cleaned files, read a few at a time. A contents list that cannot be read does not refuse the
  // book: it has no chapters until they are next asked for.
  await fillChapters(db, bookId, storedBookReader(bucket, book.slug)).catch((err: unknown) =>
    logEvent("upload_chapters_not_filled", { book_id: bookId, error: err }, { level: "warn" }),
  );
  const { title, author, language } = manifest.metadata;
  const [ready] = await db
    .update(books)
    .set({
      title: title.slice(0, 300),
      author: (author ?? "Unknown author").slice(0, 200),
      language: language.slice(0, 12),
      epubUrl: `reader/${book.slug}/manifest.json`,
      fileStatus: "ready",
      fileBytes,
      updatedAt: new Date(),
    })
    .where(and(eq(books.id, bookId), eq(books.fileStatus, "preparing")))
    .returning({ id: books.id });
  if (!ready) await clearIfRemoved(db, bucket, bookId, book.slug);
}

/** A book removed while it was being unpacked: what the run wrote after that goes too. */
async function clearIfRemoved(
  db: Db,
  bucket: R2Bucket,
  bookId: string,
  slug: string,
): Promise<boolean> {
  const [kept] = await db.select({ id: books.id }).from(books).where(eq(books.id, bookId));
  if (!kept) await deleteFiles(bucket, slug);
  return !kept;
}

async function writeBookFiles(
  bucket: R2Bucket,
  folder: string,
): Promise<{ manifest: ExplodeResult["manifest"]; fileBytes: number }> {
  const original = `${folder}/${ORIGINAL_FILE}`;
  const stored = await storage(bucket.head(original));
  if (!stored) throw new StorageError("the uploaded file is missing");
  const source: ZipSource = {
    size: stored.size,
    async read(offset, length) {
      const part = await storage(bucket.get(original, { range: { offset, length } }));
      if (!part) throw new StorageError("the uploaded file is missing");
      return new Uint8Array(await storage(part.arrayBuffer()));
    },
  };
  const pending = new Set<Promise<unknown>>();
  let fileBytes = stored.size;
  const put: PutFile = async (path, size, chunks) => {
    const key = `${folder}/${path}`;
    fileBytes += size;
    if (size > HELD_BYTES) return putStream(bucket, key, size, chunks);
    const held: Uint8Array[] = [];
    for await (const chunk of chunks) held.push(chunk);
    if (pending.size >= PUTS_AT_ONCE) await Promise.race(pending);
    const work = storage(bucket.put(key, Buffer.concat(held)));
    pending.add(work);
    void work.then(
      () => pending.delete(work),
      () => {}, // stays in the set, so the next wait throws it
    );
  };
  try {
    const { manifest, positionList } = await unpackBook(source, put);
    await Promise.all(pending);
    await storage(
      Promise.all([
        bucket.put(`${folder}/position-list.json`, JSON.stringify(positionList)),
        bucket.put(`${folder}/manifest.json`, JSON.stringify(manifest)),
      ]),
    );
    return { manifest, fileBytes };
  } finally {
    await Promise.allSettled(pending); // nothing may land after a failed book's files are deleted
  }
}

async function putStream(
  bucket: R2Bucket,
  key: string,
  size: number,
  chunks: Parameters<PutFile>[2],
): Promise<void> {
  const { readable, writable } = new FixedLengthStream(size);
  const stored = storage(bucket.put(key, readable));
  stored.catch(() => {}); // awaited below, or superseded by the book's own fault
  const writer = writable.getWriter();
  try {
    for await (const chunk of chunks) await storage(writer.write(chunk));
    await storage(writer.close());
  } catch (err) {
    await writer.abort(err).catch(() => {});
    await stored.catch(() => {});
    throw err;
  }
  await stored;
}

async function failUpload(
  db: Db,
  bucket: R2Bucket,
  bookId: string,
  problem: string,
): Promise<void> {
  const [failed] = await db
    .update(books)
    .set({ fileStatus: "failed", fileProblem: problem, updatedAt: new Date() })
    .where(and(eq(books.id, bookId), eq(books.fileStatus, "preparing")))
    .returning({ slug: books.slug });
  if (!failed) return;
  await deleteFiles(bucket, failed.slug);
  // Only once its files are gone do they stop counting: stored files that storage would not delete still take the reader's room,
  // until the reader removes the book.
  await db.update(books).set({ fileBytes: 0 }).where(eq(books.id, bookId));
}

/**
 * Uploads whose first run was cut off (a Worker gets 30 seconds after its answer) or lost storage, oldest first. A release's import
 * that was cut off is failed at once, with the files it had written, since its writer has the file to send again.
 */
export async function sweepUploads(db: Db, bucket: R2Bucket, now = Date.now()): Promise<void> {
  const cutOff = and(
    eq(books.fileStatus, "preparing"),
    lt(books.updatedAt, new Date(now - HOLD_MS)),
  );
  const imports = await db
    .select({ id: books.id })
    .from(books)
    .where(and(eq(books.sourceType, "release"), cutOff))
    .limit(SWEEP_BOOKS);
  for (const { id } of imports) {
    await db.delete(bookChapters).where(eq(bookChapters.bookId, id));
    await failUpload(db, bucket, id, "Foxing could not finish reading that file. Send it again.");
  }
  const due = await db
    .select({ id: books.id, createdAt: books.createdAt, updatedAt: books.updatedAt })
    .from(books)
    .where(and(eq(books.sourceType, "upload"), cutOff))
    .orderBy(asc(books.updatedAt))
    .limit(SWEEP_BOOKS);
  const failures: unknown[] = [];
  for (const book of due) {
    try {
      if (book.createdAt.getTime() < now - GIVE_UP_MS) {
        await failUpload(
          db,
          bucket,
          book.id,
          "Foxing could not finish adding this book. Remove it and upload it again.",
        );
        continue;
      }
      const [held] = await db
        .update(books)
        .set({ updatedAt: new Date() })
        .where(and(eq(books.id, book.id), eq(books.updatedAt, book.updatedAt)))
        .returning({ id: books.id });
      if (held) await unpackUpload(db, bucket, book.id);
    } catch (err) {
      failures.push(err);
    }
  }
  if (failures.length)
    throw new Error(`${failures.length} uploads failed: ${errorMessage(failures[0])}`);
}

export async function removeUpload(
  db: Db,
  bucket: R2Bucket,
  userId: string,
  bookId: string,
): Promise<void> {
  const [book] = await db
    .select({ id: books.id, slug: books.slug })
    .from(books)
    .where(and(eq(books.id, bookId), eq(books.addedBy, userId), eq(books.sourceType, "upload")));
  if (!book) throw domainErrors.notFound("Book not found.");
  // The files first: after a failed delete the book is still listed, so its reader can remove it again and no file is left behind.
  await deleteFiles(bucket, book.slug);
  await db.delete(books).where(eq(books.id, book.id));
}

export const uploadsOf = (userId: string) =>
  and(eq(books.addedBy, userId), eq(books.sourceType, "upload"));

/** The files of a leaving reader's uploads. Call it before the account is erased, which deletes the rows that name them, and run what it returns once the erase has gone through. */
export async function uploadFilesOf(
  db: Db,
  bucket: R2Bucket,
  userId: string,
): Promise<() => Promise<void>> {
  const rows = await db.select({ slug: books.slug }).from(books).where(uploadsOf(userId));
  return async () => {
    for (const { slug } of rows) await deleteFiles(bucket, slug);
  };
}

/**
 * The daily look for folders with no book: a delete that failed half way must not leave a person's file behind. A folder is left alone
 * for a day, since a file is stored just before its row.
 */
export async function sweepOrphanFiles(db: Db, bucket: R2Bucket, now = Date.now()): Promise<void> {
  for (const kind of ["u_", "r_"]) {
    let cursor: string | undefined;
    do {
      const page = await bucket.list({ prefix: `reader/${kind}`, delimiter: "/", cursor });
      const slugs = page.delimitedPrefixes.map((folder) => folder.split("/")[1]);
      const kept = await db
        .select({ slug: books.slug })
        .from(books)
        .where(inList(books.slug, slugs));
      const named = new Set(kept.map((b) => b.slug));
      for (const slug of slugs.filter((s) => !named.has(s))) {
        const [file] = (await bucket.list({ prefix: `reader/${slug}/`, limit: 1 })).objects;
        if (file && file.uploaded.getTime() < now - DAY_MS) await deleteFiles(bucket, slug);
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
}

export async function deleteFiles(bucket: R2Bucket, slug: string): Promise<void> {
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: `reader/${slug}/`, cursor });
    if (page.objects.length) await bucket.delete(page.objects.map((o) => o.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}
