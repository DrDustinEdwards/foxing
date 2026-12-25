// A book's forum: its open talk page, every signed-in reader's with no club and no seat. It is one `clubs` row marked `is_forum`, made
// the first time the page is asked for, so its threads, posts, reports and blocks are the reads' own (read-talk.ts) and the gate
// decides who sees what (read-gate.ts). The row belongs to Foxing's own account, never to the reader who happened to arrive first.
import type * as W from "@foxing/types";
import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "../db";
import type { Book } from "../repositories/catalog/books";
import { clubPosts, clubThreads, clubs, user } from "../schema";
import { bookKind, ensureChapters } from "./chapters";
import { domainErrors } from "./errors";
import { bookAccess, readGate } from "./read-gate";
import { openChapterThread, readThreads, threadPage } from "./read-talk";

/** Foxing's own account: the oldest account on the admin list, `except` one that is being deleted. Null when none has signed up. */
export async function houseId(
  db: Db,
  admins: ReadonlyArray<string>,
  except?: string,
): Promise<string | null> {
  if (admins.length === 0) return null;
  const [row] = await db
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        inArray(sql`lower(${user.email})`, [...admins]),
        except ? ne(user.id, except) : undefined,
      ),
    )
    .orderBy(user.createdAt)
    .limit(1);
  return row?.id ?? null;
}

const forumRow = async (db: Db, bookId: string) =>
  (
    await db
      .select({ id: clubs.id })
      .from(clubs)
      .where(and(eq(clubs.currentBookId, bookId), eq(clubs.isForum, true)))
  )[0];

/**
 * Whether the book's forum has been made. A reader's own upload has none, and a release's is only there for someone who may open some
 * of it: both are "not found".
 */
export async function findForum(db: Db, viewerId: string, book: Book): Promise<string | null> {
  const kind = bookKind(book);
  if (
    kind === "upload" ||
    book.withdrawnBy === "admin" ||
    (kind === "release" && !(await bookAccess(db, viewerId, book)))
  )
    throw domainErrors.notFound("Book not found.");
  return (await forumRow(db, book.id))?.id ?? null;
}

/** The book's forum, made on first need (clubs_forum_book_uq: two arrivals share one). */
async function forumOf(
  db: Db,
  viewerId: string,
  book: Book,
  admins: ReadonlyArray<string>,
): Promise<string> {
  const found = await findForum(db, viewerId, book);
  if (found) return found;
  const creatorId = await houseId(db, admins);
  if (!creatorId) throw domainErrors.notFound("This book has no talk page yet.");
  const [made] = await db
    .insert(clubs)
    .values({ name: book.title, creatorId, currentBookId: book.id, isForum: true })
    .onConflictDoNothing()
    .returning({ id: clubs.id });
  return (made ?? (await forumRow(db, book.id))).id;
}

/** GET /books/:id/forum: the general threads, and each chapter with whether its talk is open to this reader and how much is there. */
export async function forumPage(
  db: Db,
  bucket: R2Bucket | undefined,
  viewerId: string,
  book: Book,
  admins: ReadonlyArray<string>,
  q?: string,
): Promise<W.BookForumPage> {
  const forumId = await forumOf(db, viewerId, book, admins);
  const [gate, threads, chapters, counts] = await Promise.all([
    readGate(db, viewerId, forumId),
    readThreads(db, viewerId, forumId, undefined, q),
    ensureChapters(db, bucket, book),
    db
      .select({ chapterId: clubThreads.chapterId, n: sql<number>`count(${clubPosts.id})` })
      .from(clubThreads)
      .leftJoin(
        clubPosts,
        and(
          eq(clubPosts.threadId, clubThreads.id),
          eq(clubPosts.isRemoved, false),
          isNull(clubPosts.heldAt),
        ),
      )
      .where(and(eq(clubThreads.clubId, forumId), sql`${clubThreads.chapterId} is not null`))
      .groupBy(clubThreads.chapterId),
  ]);
  const posts = new Map(counts.map((c) => [c.chapterId, Number(c.n)]));
  return {
    forum: { id: forumId, slug: null, title: book.title, bookSlug: book.slug },
    canWrite: !!gate?.post,
    ...threads,
    chapters: chapters
      .filter((c) => c.status === "ready" && c.isBody)
      .map((c) => {
        const open = !!gate?.isOpen(c.id);
        // How much is said in a chapter the reader has not reached is not theirs to know either.
        return {
          chapterId: c.id,
          title: c.title,
          open,
          postCount: open ? (posts.get(c.id) ?? 0) : 0,
        };
      }),
  };
}

/** GET /books/:id/forum/chapters/:chapterId: the chapter's thread, made on first need. Closed until the reader has got that far. */
export async function forumChapter(
  db: Db,
  viewerId: string,
  book: Book,
  admins: ReadonlyArray<string>,
  chapterId: string,
  cursor?: string,
): Promise<W.ReadThreadPage> {
  const forumId = await forumOf(db, viewerId, book, admins);
  const gate = await readGate(db, viewerId, forumId);
  const thread = gate?.isOpen(chapterId) ? await openChapterThread(db, forumId, chapterId) : null;
  if (!thread) throw domainErrors.chapterClosed();
  return threadPage(db, viewerId, thread.id, cursor);
}
