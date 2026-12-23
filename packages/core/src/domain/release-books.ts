// A release: a writer's or leader's own text, the one kind of brought book that seat-holders may open. It is a books row (source_type
// 'release', slug r_...) with its stated rights (book_rights) and one stored file per chapter, reader/<slug>/ch-<chapter id>.xhtml;
// an imported EPUB's pictures and styles sit under res/. index.json beside them holds what the reader's manifest needs without
// opening a chapter. Foxing's form and Carrel both come in through putReleaseChapter. Who may open a chapter is the gate's to say.
import type { CreateReleaseInput, UpdateReleaseInput } from "@foxing/types";
import type * as W from "@foxing/types";
import {
  and,
  count,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import { nanoid } from "nanoid";
import { type Db, chunked, inList } from "../db";
import { bookOrders } from "../repositories/bought";
import { deleteDigestsForBook } from "../repositories/companion";
import {
  bookChapters,
  bookRights,
  books,
  clubMembers,
  clubs,
  orders,
  readChapters,
} from "../schema";
import { listChapters, toBookChapter } from "./chapters";
import { domainErrors } from "./errors";
import { SEATED } from "./membership";
import { bookSlug } from "./text";
import { deleteFiles, sweepOrphanFiles, UPLOAD_MAX_BYTES } from "./uploads";
import { assertAllowed } from "./word-filter";
import { pageChapters } from "./writer-page";

const RELEASE_LIMIT = 50;
/** An import is split with the whole file in memory, and a Worker has 128 MB. */
export const RELEASE_IMPORT_MAX_BYTES = UPLOAD_MAX_BYTES;

export function isReleaseSlug(slug: string): boolean {
  return slug.startsWith("r_");
}

export type Book = typeof books.$inferSelect;

/** What an imported book brought besides its chapters, kept beside the files. */
export interface ReleaseIndex {
  resources: { path: string; type: string }[];
  coverPath: string | null;
}

export const fileKey = (slug: string, path: string) => `reader/${slug}/${path}`;
const ms = (d: Date | null | undefined) => (d ? d.getTime() : null);

export const bookRef = (b: Book): W.BookRef => ({
  id: b.id,
  slug: b.slug,
  title: b.title,
  author: b.author,
  coverUrl: b.coverUrl,
});

export async function bookRefs(db: Db, sales: { bookId: string | null }[]): Promise<W.BookRef[]> {
  const ids = sales.flatMap((s) => s.bookId ?? []);
  const found: Book[] = [];
  for (const some of chunked(ids))
    found.push(...(await db.select().from(books).where(inArray(books.id, some))));
  return found.map(bookRef);
}

export async function readIndex(bucket: R2Bucket, slug: string): Promise<ReleaseIndex> {
  const stored = await bucket.get(fileKey(slug, "index.json"));
  return stored ? ((await stored.json()) as ReleaseIndex) : { resources: [], coverPath: null };
}

/** The writer's own release, or not found: nobody else learns that it exists. */
export async function ownRelease(db: Db, userId: string, bookId: string): Promise<Book> {
  const [book] = await db
    .select()
    .from(books)
    .where(and(eq(books.id, bookId), eq(books.addedBy, userId), eq(books.sourceType, "release")));
  if (!book) throw domainErrors.notFound("Release not found.");
  return book;
}

/** A release an admin withdrew takes no more changes. */
export async function editableRelease(db: Db, userId: string, bookId: string): Promise<Book> {
  const book = await ownRelease(db, userId, bookId);
  if (book.withdrawnBy === "admin")
    throw domainErrors.forbidden("Foxing withdrew this release, so it can't be changed.");
  return book;
}

async function readsOf(db: Db, bookIds: string[]): Promise<Map<string, W.ReadRef[]>> {
  const out = new Map<string, W.ReadRef[]>();
  if (bookIds.length === 0) return out;
  const rows = await db
    .select({ id: clubs.id, slug: clubs.slug, title: clubs.name, bookId: clubs.currentBookId })
    .from(clubs)
    .where(inArray(clubs.currentBookId, bookIds))
    .orderBy(desc(clubs.createdAt));
  for (const { bookId, ...read } of rows) out.set(bookId!, [...(out.get(bookId!) ?? []), read]);
  return out;
}

export async function listReleases(db: Db, userId: string): Promise<W.ReleaseCard[]> {
  const mine = await db
    .select()
    .from(books)
    .where(and(eq(books.addedBy, userId), eq(books.sourceType, "release")))
    .orderBy(desc(books.createdAt));
  const ids = mine.map((b) => b.id);
  if (ids.length === 0) return [];
  const [counts, reads] = await Promise.all([
    db
      .select({
        bookId: bookChapters.bookId,
        all: count(),
        ready: sql<number>`sum(${bookChapters.status} = 'ready')`,
      })
      .from(bookChapters)
      .where(inArray(bookChapters.bookId, ids))
      .groupBy(bookChapters.bookId),
    readsOf(db, ids),
  ]);
  const byBook = new Map(counts.map((c) => [c.bookId, c]));
  return mine.map((b) => ({
    book: bookRef(b),
    chaptersReady: Number(byBook.get(b.id)?.ready ?? 0),
    chapterCount: byBook.get(b.id)?.all ?? 0,
    reads: reads.get(b.id) ?? [],
    withdrawnAt: ms(b.withdrawnAt),
  }));
}

async function releasePage(db: Db, book: Book): Promise<W.ReleasePage> {
  const [page] = await db
    .select({ id: clubs.id })
    .from(clubs)
    .where(and(eq(clubs.creatorId, book.addedBy ?? ""), eq(clubs.isWriter, true)));
  const [chapters, onPage, [rights], reads] = await Promise.all([
    listChapters(db, book.id),
    page ? pageChapters(db, page.id, [book]) : null,
    db.select().from(bookRights).where(eq(bookRights.bookId, book.id)),
    readsOf(db, [book.id]),
  ]);
  return {
    book: bookRef(book),
    chaptersReady: chapters.filter((c) => c.status === "ready").length,
    chapterCount: chapters.length,
    reads: reads.get(book.id) ?? [],
    withdrawnAt: ms(book.withdrawnAt),
    description: book.description,
    language: book.language,
    aiAllowed: book.aiAllowed ?? false,
    rights: {
      basis: rights.basis as W.RightsBasis,
      statement: rights.statement,
      statedAt: rights.statedAt.getTime(),
    },
    notInSelect: !!rights.notInSelectAt,
    openToClubs: book.openToClubs,
    onPage:
      book.freeChapters === null
        ? null
        : {
            freeChapters: book.freeChapters,
            freeAfterDays: book.freeAfterDays,
            priceCents: book.priceCents,
          },
    opensAt: Object.fromEntries(
      (onPage?.get(book.id) ?? []).map((c) => [c.chapterId, ms(c.opensAt)]),
    ),
    chapters: chapters.map(toBookChapter),
    importStatus: book.fileStatus as W.FileStatus | null,
    importProblem: book.fileProblem,
  };
}

/**
 * A person's releases for their account export: what each book is, the rights they stated, its chapter list, and where its whole
 * text and its EPUB are downloaded.
 */
export async function releasesForExport(db: Db, userId: string) {
  const mine = await db
    .select({ book: books, rights: bookRights })
    .from(books)
    .innerJoin(bookRights, eq(bookRights.bookId, books.id))
    .where(and(eq(books.addedBy, userId), eq(books.sourceType, "release")));
  const chapters = await db
    .select({ bookId: bookChapters.bookId, title: bookChapters.title, status: bookChapters.status })
    .from(bookChapters)
    .where(
      inList(
        bookChapters.bookId,
        mine.map((m) => m.book.id),
      ),
    )
    .orderBy(bookChapters.position);
  return mine.map(({ book, rights }) => ({
    title: book.title,
    author: book.author,
    description: book.description,
    language: book.language,
    coverUrl: book.coverUrl,
    aiAllowed: book.aiAllowed ?? false,
    rights: { basis: rights.basis, statement: rights.statement, statedAt: ms(rights.statedAt) },
    withdrawnAt: ms(book.withdrawnAt),
    chapters: chapters
      .filter((c) => c.bookId === book.id)
      .map(({ title, status }) => ({ title, status })),
    textUrl: `/api/v1/releases/${book.id}/text`,
    epubUrl: `/api/v1/releases/${book.id}/epub`,
  }));
}

export async function getRelease(db: Db, userId: string, bookId: string): Promise<W.ReleasePage> {
  return releasePage(db, await ownRelease(db, userId, bookId));
}

/** The book and why it may be shared are written together: a release never exists without its stated rights. */
export async function createRelease(
  db: Db,
  actor: { userId: string; displayName?: string | null },
  input: CreateReleaseInput,
): Promise<W.ReleasePage> {
  const [{ n }] = await db
    .select({ n: count() })
    .from(books)
    .where(
      and(
        eq(books.addedBy, actor.userId),
        eq(books.sourceType, "release"),
        isNull(books.withdrawnAt),
      ),
    );
  if (n >= RELEASE_LIMIT)
    throw domainErrors.conflict(`You can keep ${RELEASE_LIMIT} releases. Remove one first.`);
  const author = input.author ?? actor.displayName?.trim();
  if (!author) throw domainErrors.validation("Give the name that goes on the book.");
  assertAllowed(input.title, author, input.description);
  const id = nanoid();
  const slug = bookSlug("r");
  const now = new Date();
  await db.batch([
    db.insert(books).values({
      id,
      slug,
      title: input.title,
      author,
      description: input.description ?? null,
      language: input.language,
      coverUrl: input.coverUrl ?? null,
      source: "release",
      sourceType: "release",
      addedBy: actor.userId,
      aiAllowed: input.aiAllowed,
    }),
    db.insert(bookRights).values({
      bookId: id,
      basis: input.rights.basis,
      statement: input.rights.statement,
      statedBy: actor.userId,
      statedAt: now,
    }),
  ]);
  return getRelease(db, actor.userId, id);
}

export async function updateRelease(
  db: Db,
  userId: string,
  bookId: string,
  input: UpdateReleaseInput,
): Promise<W.ReleasePage> {
  const book = await editableRelease(db, userId, bookId);
  const { rights, notInSelect, ...fields } = input;
  assertAllowed(fields.title, fields.author, fields.description);
  // A book going into KDP Select leaves the writer's page with it: Amazon allows it nowhere else.
  const off =
    notInSelect === false ? { freeChapters: null, priceCents: null, openToClubs: false } : {};
  await db
    .update(books)
    .set({ ...fields, ...off, updatedAt: new Date() })
    .where(eq(books.id, book.id));
  if (fields.aiAllowed === false) await deleteDigestsForBook(db, book.id);
  // A changed statement is stated again, by this person, now.
  if (rights || notInSelect !== undefined)
    await db
      .update(bookRights)
      .set({
        ...(rights && { ...rights, statedBy: userId, statedAt: new Date() }),
        ...(notInSelect !== undefined && { notInSelectAt: notInSelect ? new Date() : null }),
      })
      .where(eq(bookRights.bookId, book.id));
  return getRelease(db, userId, bookId);
}

/** An order for the finished book: paid for, or with a checkout still open. */
const everOrdered = (db: Db, bookId: string) =>
  db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.bookId, bookId), ne(orders.status, "expired")));

/** A published read of it, or a chapter that has opened on the writer's page: readers' notes may hang off either. */
const everPublished = (db: Db, bookId: string) =>
  db
    .select({ id: clubs.id })
    .from(clubs)
    .where(
      and(
        isNotNull(clubs.publishedAt),
        or(
          eq(clubs.currentBookId, bookId),
          and(
            eq(clubs.isWriter, true),
            exists(
              db
                .select({ id: readChapters.chapterId })
                .from(readChapters)
                .innerJoin(bookChapters, eq(bookChapters.id, readChapters.chapterId))
                .where(
                  and(
                    eq(readChapters.clubId, clubs.id),
                    eq(bookChapters.bookId, bookId),
                    lte(readChapters.opensAt, new Date()),
                  ),
                ),
            ),
          ),
        ),
      ),
    )
    .limit(1);

/**
 * A release any published read used, or anyone bought, is withdrawn, never deleted: readers' notes hang off it, and its seats and buyers
 * keep the files (sweepWithdrawnReleases removes them once none is left). Any other is deleted, files and all.
 */
export async function removeRelease(
  db: Db,
  bucket: R2Bucket,
  userId: string,
  bookId: string,
): Promise<{ withdrawn: boolean }> {
  const book = await ownRelease(db, userId, bookId);
  // One statement decides and deletes, so a read published at the same moment cannot lose its book. The row goes before the files:
  // a failed delete leaves a release that still opens.
  const [deleted] = await db
    .delete(books)
    .where(
      and(
        eq(books.id, book.id),
        notExists(everPublished(db, book.id)),
        notExists(everOrdered(db, book.id)),
      ),
    )
    .returning({ id: books.id });
  if (deleted) {
    await deleteFiles(bucket, book.slug);
    return { withdrawn: false };
  }
  if (!book.withdrawnAt)
    await db
      .update(books)
      .set({ withdrawnAt: new Date(), withdrawnBy: "writer", updatedAt: new Date() })
      .where(eq(books.id, book.id));
  return { withdrawn: true };
}

/** An admin's withdrawal closes the files to everyone at once (the gate reads withdrawn_by). False when there is no such release. */
export async function withdrawReleaseAsAdmin(db: Db, bookId: string): Promise<boolean> {
  const changed = await db
    .update(books)
    .set({ withdrawnAt: new Date(), withdrawnBy: "admin", updatedAt: new Date() })
    .where(and(eq(books.id, bookId), eq(books.sourceType, "release")))
    .returning({ id: books.id });
  return changed.length > 0;
}

/**
 * The daily clean-up behind a writer's withdrawal: the files go, the writer's own among them, once no reader has bought the book or
 * holds a seat in a read of it. A canceled read counts, since its seats keep what had opened. The chapter rows stay, without a file,
 * so notes and talk keep their place. Folders no book names any more go too.
 */
export async function sweepWithdrawnReleases(db: Db, bucket: R2Bucket): Promise<number> {
  const withdrawn = await db
    .selectDistinct({ id: books.id, slug: books.slug })
    .from(books)
    .innerJoin(bookChapters, and(eq(bookChapters.bookId, books.id), isNotNull(bookChapters.href)))
    .where(and(eq(books.sourceType, "release"), isNotNull(books.withdrawnAt)));
  let swept = 0;
  for (const book of withdrawn) {
    const [seat] = await db
      .select({ userId: clubMembers.userId })
      .from(clubMembers)
      .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
      .where(
        and(
          eq(clubs.currentBookId, book.id),
          isNotNull(clubs.publishedAt),
          inArray(clubMembers.status, SEATED),
          ne(clubMembers.role, "owner"),
        ),
      )
      .limit(1);
    if (seat || (await bookOrders(db, book.id)).length > 0) continue;
    // The files first: a failed delete leaves the book for the next sweep.
    await deleteFiles(bucket, book.slug);
    await db.update(bookChapters).set({ href: null }).where(eq(bookChapters.bookId, book.id));
    swept++;
  }
  await sweepOrphanFiles(db, bucket);
  return swept;
}
