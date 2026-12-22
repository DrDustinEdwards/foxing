// A reader's own DRM-free EPUB: unpacked into the reader's files (R2 reader/<slug>/), stored as a source_type 'upload' book that only
// its uploader can open. Every catalog read is scoped to source_type 'catalog', so an upload never appears anywhere else.
import { and, count, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { Db } from "../db";
import { books } from "../schema";
import { domainErrors } from "./errors";
import { fillChapters } from "./chapters";
import { changeBookStatus } from "./library";
import { explodeEpub, UNPACK_LIMIT_MESSAGE, type ExplodeResult } from "./epub-explode";

export const UPLOAD_MAX_BYTES = 25 * 1024 * 1024;
// The Worker has 128 MB: the file, its unpacked copy and the cleaned markup must all fit.
const UNPACKED_MAX_BYTES = 40 * 1024 * 1024;
const UPLOAD_LIMIT = 50;

// Font obfuscation is the only encryption an open EPUB uses; any other algorithm is a DRM scheme, which Foxing never opens.
const FONT_ALGORITHMS = new Set([
  "http://www.idpf.org/2008/embedding",
  "http://ns.adobe.com/pdf/enc#RC",
]);

export function refuseDrm(files: ExplodeResult["files"]): void {
  const encryption = files.get("META-INF/encryption.xml")?.toString("utf-8") ?? "";
  const algorithms = [...encryption.matchAll(/Algorithm\s*=\s*["']([^"']+)["']/g)].map((m) => m[1]);
  if (algorithms.some((a) => !FONT_ALGORITHMS.has(a)) || files.has("META-INF/rights.xml"))
    throw domainErrors.validation("This book has DRM. Foxing only opens DRM-free books.");
}

export async function addUpload(
  db: Db,
  bucket: R2Bucket,
  actor: { userId: string; timezone?: string | null },
  bytes: ArrayBuffer,
): Promise<{ bookId: string; slug: string; title: string }> {
  if (bytes.byteLength > UPLOAD_MAX_BYTES)
    throw domainErrors.validation("That file is over 25 MB.");
  const [{ n }] = await db
    .select({ n: count() })
    .from(books)
    .where(and(eq(books.addedBy, actor.userId), eq(books.sourceType, "upload")));
  if (n >= UPLOAD_LIMIT)
    throw domainErrors.conflict(`You can keep ${UPLOAD_LIMIT} uploaded books. Remove one first.`);

  let exploded: ExplodeResult;
  try {
    exploded = await explodeEpub(Buffer.from(bytes), UNPACKED_MAX_BYTES);
  } catch (err) {
    throw domainErrors.validation(
      err instanceof Error && err.message === UNPACK_LIMIT_MESSAGE
        ? "That book is too large once opened."
        : "That file is not a readable EPUB.",
    );
  }
  refuseDrm(exploded.files);

  const slug = `u_${nanoid(14)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "x")}`;
  const put = (key: string, body: Uint8Array | string) => bucket.put(`reader/${slug}/${key}`, body);
  const entries: [string, Uint8Array | string][] = [
    ...exploded.files,
    ["manifest.json", JSON.stringify(exploded.manifest)],
    ["position-list.json", JSON.stringify(exploded.positionList)],
  ];
  const { title, author, language } = exploded.manifest.metadata;
  let bookId: string;
  try {
    for (let i = 0; i < entries.length; i += 8)
      await Promise.all(entries.slice(i, i + 8).map(([k, v]) => put(k, v)));
    [{ id: bookId }] = await db
      .insert(books)
      .values({
        title: title.slice(0, 300),
        author: (author ?? "Unknown author").slice(0, 200),
        slug,
        source: "upload",
        sourceType: "upload",
        language: language.slice(0, 12),
        epubUrl: `reader/${slug}/manifest.json`,
        addedBy: actor.userId,
      })
      .returning({ id: books.id });
  } catch (err) {
    await deleteFiles(bucket, slug); // no half-stored book
    throw err;
  }
  // A contents list that cannot be read does not refuse the book: it has no chapters until they are next asked for.
  await fillChapters(
    db,
    bookId,
    async (path) => exploded.files.get(path)?.toString("utf-8") ?? null,
  ).catch(() => 0);
  try {
    await fillChapters(
      db,
      bookId,
      async (path) => exploded.files.get(path)?.toString("utf-8") ?? null,
    );
    await changeBookStatus(db, actor, bookId, "reading");
  } catch (err) {
    await db.delete(books).where(eq(books.id, bookId));
    await deleteFiles(bucket, slug);
    throw err;
  }
  return { bookId, slug, title };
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
  await db.delete(books).where(eq(books.id, book.id)); // the row first: a failed delete leaves a book that still opens
  await deleteFiles(bucket, book.slug);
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

export async function deleteFiles(bucket: R2Bucket, slug: string): Promise<void> {
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: `reader/${slug}/`, cursor });
    if (page.objects.length) await bucket.delete(page.objects.map((o) => o.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}
