// A read's talk, by the gate: one thread for each chapter, open to a reader once they finish that chapter (or ask to see it), and the
// general threads any seat may read. Notes are read-notes.ts; who holds a seat is the gate's to say (read-gate.ts), never this file's.
import type * as W from "@foxing/types";
import {
  decodeCursor,
  encodeCursor,
  likeContains,
  olderThan,
} from "@dustinedwards/site-runtime/d1";
import { and, asc, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../db";
import { emit, type EventActor } from "../events";
import * as clubsRepo from "../repositories/clubs";
import { getProfileSummaries } from "../repositories/profiles";
import { likeSummary } from "../repositories/reactions";
import { forgetHeld, hasBlocked, notBlocked, notHeld } from "../repositories/safety";
import { bookChapters, books, clubPosts, clubThreads, clubs, readChapters } from "../schema";
import { domainErrors } from "./errors";
import { readGate, type ReadGate } from "./read-gate";
import { queueHeld, screen } from "./screen";
import { assertAllowed } from "./word-filter";

type Thread = clubsRepo.ClubThread;
type Post = clubsRepo.ClubPost;
/** What changed, for the read's open screens: ids only, and each screen asks again through the gate. */
type Told = { readId: string; live: W.ReadLiveMessage };

const PAGE = 50;

/** May this viewer read the thread, and write in it? A chapter's thread by that chapter's answers, a general one by the seat. */
export function threadAccess(gate: ReadGate, thread: Pick<Thread, "chapterId">) {
  if (!thread.chapterId) return { read: gate.talk, write: gate.post };
  const answers = gate.answers(thread.chapterId);
  return { read: answers.group, write: answers.group && answers.write };
}

async function openThread(db: Db, viewerId: string, threadId: string) {
  const thread = await clubsRepo.getThreadById(db, threadId);
  const gate = thread && !thread.isRemoved ? await readGate(db, viewerId, thread.clubId) : null;
  // A thread the gate does not show answers like one that is not there.
  if (!thread || !gate || !threadAccess(gate, thread).read)
    throw domainErrors.notFound("Thread not found.");
  // So does one the screen holds, to all but its writer and the leaders, who answer for it from their reports.
  if (thread.heldAt && thread.authorId !== viewerId && !gate.leads)
    throw domainErrors.notFound("Thread not found.");
  // Nor is a general thread started by someone the viewer blocked. A chapter's thread is nobody's.
  if (!thread.chapterId && (await hasBlocked(db, viewerId, thread.authorId)))
    throw domainErrors.notFound("Thread not found.");
  return { thread, gate, ...threadAccess(gate, thread) };
}

async function threadItems(db: Db, rows: Thread[]): Promise<W.ReadThreadItem[]> {
  if (rows.length === 0) return [];
  const [people, counts] = await Promise.all([
    getProfileSummaries(
      db,
      rows.filter((t) => !t.chapterId).map((t) => t.authorId),
    ),
    db
      .select({ threadId: clubPosts.threadId, n: sql<number>`count(*)` })
      .from(clubPosts)
      .where(
        and(
          sql`${clubPosts.threadId} IN (SELECT value FROM json_each(${JSON.stringify(rows.map((t) => t.id))}))`,
          eq(clubPosts.isRemoved, false),
          isNull(clubPosts.heldAt),
        ),
      )
      .groupBy(clubPosts.threadId),
  ]);
  const postCount = new Map(counts.map((c) => [c.threadId, Number(c.n)]));
  return rows.map((t) => ({
    id: t.id,
    title: t.title,
    type: t.type === "announcement" ? "announcement" : "discussion",
    chapterId: t.chapterId,
    isPinned: t.isPinned,
    hasSpoilers: t.hasSpoilers,
    // A chapter's own thread belongs to the read, not to a person.
    author: t.chapterId ? null : (people.get(t.authorId) ?? null),
    postCount: postCount.get(t.id) ?? 0,
    createdAt: t.createdAt.getTime(),
    ...(t.heldAt ? { held: true } : {}),
  }));
}

async function postItems(db: Db, viewerId: string, rows: Post[]): Promise<W.ReadPostItem[]> {
  const ids = rows.map((p) => p.id);
  const [people, likes] = await Promise.all([
    getProfileSummaries(
      db,
      rows.map((p) => p.authorId),
    ),
    likeSummary(db, "club_post", ids, viewerId),
  ]);
  return rows.map((p) => ({
    id: p.id,
    parentPostId: p.parentPostId,
    content: p.content,
    hasSpoiler: p.hasSpoiler,
    isPinned: p.isPinned,
    author: people.get(p.authorId) ?? null,
    likeCount: likes.get(p.id)?.likeCount ?? 0,
    likedByMe: likes.get(p.id)?.likedByMe ?? false,
    createdAt: p.createdAt.getTime(),
    ...(p.heldAt ? { held: true } : {}),
  }));
}

/** A forum's ref names its book, which is where its pages live. */
async function readRef(db: Db, readId: string): Promise<W.ReadRef> {
  const [read] = await db
    .select({ id: clubs.id, slug: clubs.slug, title: clubs.name, bookSlug: books.slug })
    .from(clubs)
    .leftJoin(books, and(eq(books.id, clubs.currentBookId), eq(clubs.isForum, true)))
    .where(eq(clubs.id, readId));
  if (!read) throw domainErrors.notFound("Read not found.");
  const { bookSlug, ...ref } = read;
  return bookSlug ? { ...ref, bookSlug } : ref;
}

/** Threads with the words in their title or in a post that still stands. The table is named outright: this runs inside a one-table query. */
const mentions = (q: string) =>
  or(
    likeContains(clubThreads.title, q),
    sql`exists (select 1 from club_posts p where p.thread_id = club_threads.id and p.is_removed = 0
      and p.held_at is null and ${likeContains(sql.raw("p.content"), q)})`,
  );

/**
 * A read's general threads, pinned first, then newest; with `q`, only those that mention it. A chapter's thread is on its chapter
 * page, never here.
 */
export async function readThreads(
  db: Db,
  viewerId: string,
  readId: string,
  cursor?: string,
  q?: string,
): Promise<W.ReadThreadsPage> {
  const gate = await readGate(db, viewerId, readId);
  if (!gate?.talk) throw domainErrors.notFound("Read not found.");
  const after = decodeCursor(cursor);
  const rows = await db
    .select()
    .from(clubThreads)
    .where(
      and(
        eq(clubThreads.clubId, readId),
        isNull(clubThreads.chapterId),
        eq(clubThreads.isRemoved, false),
        notHeld(clubThreads.heldAt, clubThreads.authorId, viewerId),
        q ? mentions(q) : undefined,
        // Pinned threads all come with the first page; the pages after it are the rest, newest first.
        after
          ? and(
              eq(clubThreads.isPinned, false),
              olderThan(clubThreads.createdAt, clubThreads.id, new Date(after.at), after.id),
            )
          : undefined,
        notBlocked(db, viewerId, clubThreads.authorId),
      ),
    )
    .orderBy(
      after ? sql`0` : desc(clubThreads.isPinned),
      desc(clubThreads.createdAt),
      desc(clubThreads.id),
    )
    .limit(PAGE + 1);
  const page = rows.slice(0, PAGE);
  const last = page[page.length - 1];
  return {
    threads: await threadItems(db, page),
    nextCursor: rows.length > PAGE ? encodeCursor(last.createdAt.getTime(), last.id) : null,
  };
}

/** One thread with a page of its posts, oldest first, pinned posts ahead of the first page. */
export async function threadPage(
  db: Db,
  viewerId: string,
  threadId: string,
  cursor?: string,
): Promise<W.ReadThreadPage> {
  const { thread, write } = await openThread(db, viewerId, threadId);
  const after = decodeCursor(cursor);
  const rows = await db
    .select()
    .from(clubPosts)
    .where(
      and(
        eq(clubPosts.threadId, thread.id),
        eq(clubPosts.isRemoved, false),
        notHeld(clubPosts.heldAt, clubPosts.authorId, viewerId),
        after
          ? and(
              eq(clubPosts.isPinned, false),
              or(
                gt(clubPosts.createdAt, new Date(after.at)),
                and(eq(clubPosts.createdAt, new Date(after.at)), gt(clubPosts.id, after.id)),
              ),
            )
          : undefined,
        notBlocked(db, viewerId, clubPosts.authorId),
      ),
    )
    .orderBy(after ? sql`0` : desc(clubPosts.isPinned), asc(clubPosts.createdAt), asc(clubPosts.id))
    .limit(PAGE + 1);
  const page = rows.slice(0, PAGE);
  const last = page[page.length - 1];
  return {
    read: await readRef(db, thread.clubId),
    thread: (await threadItems(db, [thread]))[0],
    canWrite: write,
    posts: await postItems(db, viewerId, page),
    nextCursor: rows.length > PAGE ? encodeCursor(last.createdAt.getTime(), last.id) : null,
  };
}

/**
 * A chapter's one thread in a read, made the first time it is needed. The read's schedule names it (read_chapters.thread_id), so two
 * people arriving together end up in the same thread. Null when the chapter is not in the read.
 */
export async function chapterThread(
  db: Db,
  readId: string,
  chapterId: string,
): Promise<Thread | null> {
  const [row] = await db
    .select({
      threadId: readChapters.threadId,
      title: bookChapters.title,
      bookId: bookChapters.bookId,
      creatorId: clubs.creatorId,
    })
    .from(readChapters)
    .innerJoin(bookChapters, eq(bookChapters.id, readChapters.chapterId))
    .innerJoin(clubs, eq(clubs.id, readChapters.clubId))
    .where(and(eq(readChapters.clubId, readId), eq(readChapters.chapterId, chapterId)));
  if (!row) return null;
  if (row.threadId) return clubsRepo.getThreadById(db, row.threadId);
  const thread = await openChapterThread(db, readId, chapterId);
  if (!thread) return null;
  await db
    .update(readChapters)
    .set({ threadId: thread.id })
    .where(
      and(
        eq(readChapters.clubId, readId),
        eq(readChapters.chapterId, chapterId),
        isNull(readChapters.threadId),
      ),
    );
  return thread;
}

/**
 * The one thread of a chapter of the read's own book (club_threads_chapter_uq), made when it is not there: the second of two arrivals
 * inserts nothing and reads the first's. A forum's chapters have no schedule row, so this is all there is to theirs.
 */
export async function openChapterThread(
  db: Db,
  readId: string,
  chapterId: string,
): Promise<Thread | null> {
  const [row] = await db
    .select({ title: bookChapters.title, bookId: bookChapters.bookId, creatorId: clubs.creatorId })
    .from(bookChapters)
    .innerJoin(clubs, eq(clubs.currentBookId, bookChapters.bookId))
    .where(and(eq(clubs.id, readId), eq(bookChapters.id, chapterId)));
  if (!row) return null;
  await db
    .insert(clubThreads)
    .values({
      clubId: readId,
      authorId: row.creatorId,
      bookId: row.bookId,
      chapterId,
      title: row.title,
      type: "discussion",
    })
    .onConflictDoNothing();
  const [thread] = await db
    .select()
    .from(clubThreads)
    .where(and(eq(clubThreads.clubId, readId), eq(clubThreads.chapterId, chapterId)));
  return thread;
}

/** A general thread. An announcement tells everyone in the read, so only its leaders start one. */
export async function createThread(
  db: Db,
  actor: EventActor,
  readId: string,
  input: W.CreateReadThreadInput,
): Promise<{ thread: W.ReadThreadItem } & Told> {
  const gate = await readGate(db, actor.userId, readId);
  if (!gate?.talk) throw domainErrors.notFound("Read not found.");
  if (!gate.post) throw domainErrors.forbidden("You cannot write in this read.");
  if (input.type === "announcement" && !gate.leads)
    throw domainErrors.forbidden("Only the people leading a read can announce.");
  assertAllowed(input.title, input.body);
  // A held thread keeps its first post behind it: the post is reached only through the thread.
  const hold = await screen(actor.screen, input.title, input.body);
  const thread = await clubsRepo.createThread(db, readId, actor.userId, {
    type: input.type,
    title: input.title,
    hasSpoilers: input.hasSpoilers,
    heldAt: hold?.at,
  });
  if (input.body)
    await clubsRepo.createPost(db, thread.id, actor.userId, {
      content: input.body,
      hasSpoiler: input.hasSpoilers,
    });
  await queueHeld(db, actor.userId, hold, {
    type: "club_thread",
    id: thread.id,
    readId,
    text: input.body ? `${input.title}\n${input.body}` : input.title,
  });
  if (thread.type === "announcement" && !hold) {
    await emit(db, "club.thread.announced", actor, {
      recipientIds: await clubsRepo.listActiveMemberIds(db, readId, actor.userId),
      clubName: (await readRef(db, readId)).title,
      threadTitle: thread.title,
      threadId: thread.id,
    });
  }
  return {
    thread: (await threadItems(db, [thread]))[0],
    readId,
    live: { t: "thread", threadId: thread.id, chapterId: null },
  };
}

export async function createPost(
  db: Db,
  actor: EventActor,
  threadId: string,
  input: W.CreatePostInput,
): Promise<{ post: W.ReadPostItem } & Told> {
  const { thread, write } = await openThread(db, actor.userId, threadId);
  if (!write) throw domainErrors.forbidden("You cannot write in this read.");
  assertAllowed(input.content);
  const parent = input.parentPostId ? await clubsRepo.getPostById(db, input.parentPostId) : null;
  if (input.parentPostId && (!parent || parent.isRemoved || parent.threadId !== thread.id))
    throw domainErrors.notFound("That post is not there to answer.");
  const hold = await screen(actor.screen, input.content);
  const post = await clubsRepo.createPost(db, thread.id, actor.userId, {
    ...input,
    heldAt: hold?.at,
  });
  await queueHeld(db, actor.userId, hold, {
    type: "club_post",
    id: post.id,
    readId: thread.clubId,
    text: input.content,
  });

  // The person who started a general thread hears of an answer; a chapter's thread has no such person. So does whoever is answered.
  const notify: { userId: string; type: "thread_reply" | "post_reply" }[] = [];
  if (!thread.chapterId && thread.authorId !== actor.userId)
    notify.push({ userId: thread.authorId, type: "thread_reply" });
  if (
    parent &&
    parent.authorId !== actor.userId &&
    !notify.some((n) => n.userId === parent.authorId)
  )
    notify.push({ userId: parent.authorId, type: "post_reply" });
  // Nobody is told of a post they cannot see yet.
  if (notify.length > 0 && !hold)
    await emit(db, "club.post.created", actor, { notify, threadId, threadTitle: thread.title });
  return {
    post: (await postItems(db, actor.userId, [post]))[0],
    readId: thread.clubId,
    live: { t: "post", threadId: thread.id, chapterId: thread.chapterId },
  };
}

/** A post in a chapter's own thread, which that chapter's lock covers. A leader's drafted questions go here, never into general talk. */
export async function createChapterPost(
  db: Db,
  actor: EventActor,
  readId: string,
  chapterId: string,
  input: W.CreatePostInput,
) {
  const thread = await chapterThread(db, readId, chapterId);
  if (!thread) throw domainErrors.notFound("Chapter not found.");
  return { ...(await createPost(db, actor, thread.id, input)), threadId: thread.id };
}

/** A post with its thread and the viewer's gate; not found when the gate does not show them the thread. */
async function openPost(db: Db, viewerId: string, postId: string) {
  const post = await clubsRepo.getPostById(db, postId);
  if (!post || post.isRemoved) throw domainErrors.notFound("Post not found.");
  return { post, ...(await openThread(db, viewerId, post.threadId)) };
}

/** Its writer takes a general thread down, or a leader does and may say why. A chapter's thread is never removed. */
export async function removeThread(
  db: Db,
  userId: string,
  threadId: string,
  reason?: string,
): Promise<Told> {
  const { thread, gate } = await openThread(db, userId, threadId);
  if (thread.chapterId) throw domainErrors.forbidden("A chapter's thread stays with its chapter.");
  if (thread.authorId !== userId && !gate.leads) throw domainErrors.notFound("Thread not found.");
  await db
    .update(clubThreads)
    .set({
      isRemoved: true,
      removedBy: userId,
      removedAt: new Date(),
      removedReason: reason ?? null,
    })
    .where(eq(clubThreads.id, thread.id));
  await forgetHeld(db, "club_thread", thread);
  return { readId: thread.clubId, live: { t: "thread", threadId: thread.id, chapterId: null } };
}

export async function removePost(
  db: Db,
  userId: string,
  postId: string,
  reason?: string,
): Promise<Told> {
  const { post, thread, gate } = await openPost(db, userId, postId);
  if (post.authorId !== userId && !gate.leads) throw domainErrors.notFound("Post not found.");
  await clubsRepo.removePost(db, post.id, userId, reason);
  await forgetHeld(db, "club_post", post);
  return {
    readId: thread.clubId,
    live: { t: "post", threadId: thread.id, chapterId: thread.chapterId },
  };
}

export async function pinThread(db: Db, userId: string, threadId: string, on: boolean) {
  const { thread, gate } = await openThread(db, userId, threadId);
  if (!gate.leads) throw domainErrors.notFound("Thread not found.");
  await db.update(clubThreads).set({ isPinned: on }).where(eq(clubThreads.id, thread.id));
  const live = { t: "thread", threadId: thread.id, chapterId: thread.chapterId } as const;
  return { readId: thread.clubId, live } satisfies Told;
}

export async function pinPost(db: Db, userId: string, postId: string, on: boolean): Promise<Told> {
  const { post, thread, gate } = await openPost(db, userId, postId);
  if (!gate.leads) throw domainErrors.notFound("Post not found.");
  await db.update(clubPosts).set({ isPinned: on }).where(eq(clubPosts.id, post.id));
  return {
    readId: thread.clubId,
    live: { t: "post", threadId: thread.id, chapterId: thread.chapterId },
  };
}

/** Whether the gate shows this viewer a post: whoever may read its thread may react to it. */
export async function maySeePost(db: Db, viewerId: string, postId: string): Promise<boolean> {
  return openPost(db, viewerId, postId).then(
    () => true,
    () => false,
  );
}
