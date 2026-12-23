import { nanoid } from "nanoid";
import { toDate } from "@dustinedwards/site-runtime/time";
import type { Db } from "../db";
import type { ClubPost, ClubThread } from "./clubs";
import { clubPosts, clubThreads } from "../schema";
import { eq } from "drizzle-orm";

export async function createThread(
  db: Db,
  clubId: string,
  authorId: string,
  input: {
    type?: string;
    title: string;
    bookId?: string;
    hasSpoilers?: boolean;
    expiresAt?: number;
    isAiStarter?: boolean;
    heldAt?: Date | null;
    /** The thread's first post, written with it. */
    body?: string;
  },
): Promise<ClubThread> {
  const id = nanoid();
  const thread = db
    .insert(clubThreads)
    .values({
      id,
      clubId,
      authorId,
      type: input.type ?? "discussion",
      title: input.title,
      bookId: input.bookId ?? null,
      hasSpoilers: input.hasSpoilers ?? false,
      isAiStarter: input.isAiStarter ?? false,
      expiresAt: toDate(input.expiresAt),
      heldAt: input.heldAt ?? null,
    })
    .returning();
  const [[row]] = await db.batch([
    thread,
    ...(input.body
      ? [
          db.insert(clubPosts).values({
            threadId: id,
            authorId,
            content: input.body,
            hasSpoiler: input.hasSpoilers ?? false,
          }),
        ]
      : []),
  ]);
  return row;
}

export async function getThreadById(db: Db, id: string): Promise<ClubThread | null> {
  const [row] = await db.select().from(clubThreads).where(eq(clubThreads.id, id)).limit(1);
  return row ?? null;
}

export async function removeThread(
  db: Db,
  id: string,
  removedBy: string,
): Promise<ClubThread | null> {
  const [row] = await db
    .update(clubThreads)
    .set({ isRemoved: true, removedBy, removedAt: new Date() })
    .where(eq(clubThreads.id, id))
    .returning();
  return row ?? null;
}

export async function createPost(
  db: Db,
  threadId: string,
  authorId: string,
  input: {
    content: string;
    parentPostId?: string;
    hasSpoiler?: boolean;
    heldAt?: Date | null;
    imageKey?: string;
  },
): Promise<ClubPost> {
  const [row] = await db
    .insert(clubPosts)
    .values({
      threadId,
      authorId,
      content: input.content,
      parentPostId: input.parentPostId ?? null,
      hasSpoiler: input.hasSpoiler ?? false,
      heldAt: input.heldAt ?? null,
      imageKey: input.imageKey ?? null,
    })
    .returning();
  return row;
}

export async function getPostById(db: Db, id: string): Promise<ClubPost | null> {
  const [row] = await db.select().from(clubPosts).where(eq(clubPosts.id, id)).limit(1);
  return row ?? null;
}

export async function removePost(
  db: Db,
  id: string,
  removedBy: string,
  reason?: string,
): Promise<ClubPost | null> {
  const [row] = await db
    .update(clubPosts)
    .set({ isRemoved: true, removedBy, removedReason: reason ?? null, removedAt: new Date() })
    .where(eq(clubPosts.id, id))
    .returning();
  return row ?? null;
}
