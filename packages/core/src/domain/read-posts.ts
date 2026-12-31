// The posts of a read's talk: writing one, changing it, taking it down, pinning it. Threads and what a viewer may open are read-talk.ts.
import { isUniqueViolation } from "@dustinedwards/site-runtime/d1";
import type * as W from "@foxing/types";
import { eq } from "drizzle-orm";
import type { Db } from "../db";
import type { EventActor } from "../events";
import * as clubsRepo from "../repositories/clubs";
import { forgetHeld } from "../repositories/safety";
import { clubPosts } from "../schema";
import { DomainError, domainErrors } from "./errors";
import { assertOwnPhoto, photoRefused } from "./post-photos";
import {
  chapterThread,
  openThread,
  postItems,
  tellOf,
  type TalkNotice,
  type Told,
} from "./read-talk";
import { changeHeld, queueHeld, screen } from "./screen";
import { assertAllowed } from "./word-filter";

/** All a post says, its picture's description too, for the person answering a held one. */
const postText = (content: string, imageAlt: string | null) =>
  imageAlt ? `${content}\n\nThe picture: ${imageAlt}` : content;

export async function createPost(
  db: Db,
  actor: EventActor,
  threadId: string,
  input: W.CreatePostInput,
  bucket?: R2Bucket,
): Promise<{ post: W.ReadPostItem } & Told> {
  const { thread, write, gate } = await openThread(db, actor.userId, threadId);
  if (!write) throw domainErrors.forbidden("You cannot write in this read.");
  const told = {
    readId: thread.clubId,
    live: { t: "post" as const, threadId: thread.id, chapterId: thread.chapterId },
  };
  // Sent again because the answer was lost: the post already made is the answer, and nobody is told twice.
  const sentBefore = async () => {
    const made = input.id ? await clubsRepo.getPostById(db, input.id) : null;
    if (!made) return null;
    if (made.authorId !== actor.userId || made.threadId !== thread.id)
      throw domainErrors.validation("That post could not be sent.");
    return { post: (await postItems(db, actor.userId, [made]))[0], ...told };
  };
  const earlier = await sentBefore();
  if (earlier) return earlier;
  const imageAlt = (input.imageKey && input.imageAlt) || null;
  assertAllowed(input.content, imageAlt);
  const parent = input.parentPostId ? await clubsRepo.getPostById(db, input.parentPostId) : null;
  const answers = parent && !parent.isRemoved && !parent.heldAt && parent.threadId === thread.id;
  if (input.parentPostId && !answers)
    throw domainErrors.notFound("That post is not there to answer.");
  if (input.imageKey) {
    // Without a seat this is a book's forum, where anyone signed in writes: it takes words only.
    if (!gate.seat) throw domainErrors.forbidden("Pictures are for clubs and reads.");
    await assertOwnPhoto(db, bucket, actor.userId, input.imageKey);
  }
  const hold = await screen(db, actor, input.content, imageAlt);
  const post = await clubsRepo
    .createPost(db, thread.id, actor.userId, { ...input, imageAlt, heldAt: hold?.at })
    .catch(async (err) => {
      if (!isUniqueViolation(err)) throw err;
      // Sent again while the first was still on its way.
      if (await sentBefore()) return null;
      // Two posts sent at once with one picture: the first has it.
      throw input.imageKey ? photoRefused() : err;
    });
  if (!post) return (await sentBefore())!;
  await queueHeld(db, actor.userId, hold, {
    type: "club_post",
    id: post.id,
    readId: thread.clubId,
    text: postText(input.content, imageAlt),
  });

  // The person who started a general thread hears of an answer; a chapter's thread has no such person. So does whoever is answered.
  const notify: TalkNotice[] = [];
  if (!thread.chapterId && thread.authorId !== actor.userId)
    notify.push({ userId: thread.authorId, type: "thread_reply" });
  if (
    parent &&
    parent.authorId !== actor.userId &&
    !notify.some((n) => n.userId === parent.authorId)
  )
    notify.push({ userId: parent.authorId, type: "post_reply" });
  // Nobody is told of a post they cannot see yet, for itself or for its thread.
  if (!hold && !thread.heldAt) await tellOf(db, actor, thread, gate, input.content, notify);
  return {
    post: (await postItems(db, actor.userId, [post]))[0],
    ...told,
  };
}

/** A post in a chapter's own thread, which that chapter's lock covers. A leader's drafted questions go here, never into general talk. */
export async function createChapterPost(
  db: Db,
  actor: EventActor,
  readId: string,
  chapterId: string,
  input: W.CreatePostInput,
  bucket?: R2Bucket,
) {
  const thread = await chapterThread(db, readId, chapterId);
  if (!thread) throw domainErrors.notFound("Chapter not found.");
  return { ...(await createPost(db, actor, thread.id, input, bucket)), threadId: thread.id };
}

/** A post with its thread and the viewer's gate; not found when the gate does not show them the thread. */
async function openPost(db: Db, viewerId: string, postId: string) {
  const post = await clubsRepo.getPostById(db, postId);
  if (!post || post.isRemoved) throw domainErrors.notFound("Post not found.");
  const opened = await openThread(db, viewerId, post.threadId);
  // One the screen holds is there only for its writer and the leaders.
  if (post.heldAt && post.authorId !== viewerId && !opened.gate.leads)
    throw domainErrors.notFound("Post not found.");
  return { post, ...opened };
}

/** Its writer changes what a post says, while they may still write there. It is marked as edited, and nobody is told again. */
export async function editPost(
  db: Db,
  actor: EventActor,
  postId: string,
  input: W.EditPostInput,
): Promise<{ post: W.ReadPostItem } & Told> {
  const userId = actor.userId;
  const { post, thread, write } = await openPost(db, userId, postId);
  if (post.authorId !== userId) throw domainErrors.notFound("Post not found.");
  if (!write) throw domainErrors.forbidden("You cannot write in this read.");
  assertAllowed(input.content);
  const text = postText(input.content, post.imageAlt);
  // New words are read by the screen as a new post's are. One it already holds stays held.
  const hold =
    !post.heldAt && input.content !== post.content ? await screen(db, actor, input.content) : null;
  const [row] = await db
    .update(clubPosts)
    .set({
      content: input.content,
      hasSpoiler: input.hasSpoiler ?? post.hasSpoiler,
      isEdited: true,
      heldAt: hold?.at ?? post.heldAt,
      updatedAt: new Date(),
    })
    .where(eq(clubPosts.id, post.id))
    .returning();
  await queueHeld(db, userId, hold, {
    type: "club_post",
    id: post.id,
    readId: thread.clubId,
    text,
  });
  await changeHeld(db, userId, "club_post", post, { shared: true, text });
  return {
    post: (await postItems(db, userId, [row]))[0],
    readId: thread.clubId,
    live: { t: "post", threadId: thread.id, chapterId: thread.chapterId },
  };
}

export async function removePost(
  db: Db,
  userId: string,
  postId: string,
  reason?: string,
): Promise<Told> {
  const own = await clubsRepo.getPostById(db, postId);
  // Their own words are theirs to take down with or without a seat: someone who left the read, or was removed, kept the writing.
  const mine = own?.authorId === userId && !own.isRemoved;
  const thread = mine
    ? await clubsRepo.getThreadById(db, own.threadId)
    : await openPost(db, userId, postId).then(({ gate, thread }) => (gate.leads ? thread : null));
  if (!thread) throw domainErrors.notFound("Post not found.");
  const post = await clubsRepo.removePost(db, postId, userId, reason);
  if (post) await forgetHeld(db, "club_post", post);
  return {
    readId: thread.clubId,
    live: { t: "post", threadId: thread.id, chapterId: thread.chapterId },
  };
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

/** How the gate shows this viewer a post: whoever may read its thread may react to it, and a leader may mark it. Null when hidden. */
export async function postViewer(
  db: Db,
  viewerId: string,
  postId: string,
): Promise<{ leads: boolean } | null> {
  return openPost(db, viewerId, postId).then(
    ({ gate }) => ({ leads: gate.leads }),
    (err: unknown) => {
      if (err instanceof DomainError) return null;
      throw err;
    },
  );
}
