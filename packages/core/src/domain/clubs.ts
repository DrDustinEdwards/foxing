// The club screens' own writes (a club made and edited the old way) and a read's threads and posts: authorization, event emission
// and the choice of what to fan out live, in core, never in a client or the Durable Object. Reads are reads.ts, seats seats.ts. Each write commits to D1, emits, and returns any `live` message for the API to relay to ClubRoom AFTER it
// returns: D1 first, then notify.
import { eq } from "drizzle-orm";
import type { Db } from "../db";
import type { ClubMemberRole } from "../enums";
import { emit, type EventActor } from "../events";
import * as clubsRepo from "../repositories/clubs";
import { books } from "../schema";
import { requireActive, requireClub, requireModerator, type SeatBilling } from "./club-guards";
import { domainErrors } from "./errors";
import { assertAllowed } from "./word-filter";
import * as membership from "./membership";

export type LiveMessage =
  | { t: "thread"; thread: clubsRepo.ClubThread }
  | { t: "post"; post: clubsRepo.ClubPost }
  | { t: "tally"; poll_id: string; tallies: Record<string, number>; closed?: boolean }
  | { t: "notice"; kind: string; [k: string]: unknown };

export async function createClub(
  db: Db,
  creatorId: string,
  input: Parameters<typeof clubsRepo.createClub>[2],
): Promise<clubsRepo.Club> {
  assertAllowed(input.name, input.description, input.readingPace, ...(input.genreTags ?? []));
  // The club screens have no draft: a club made there is published as it is made.
  return clubsRepo.createClub(db, creatorId, { ...input, publishedAt: new Date() });
}

export async function updateClub(
  db: Db,
  actor: EventActor,
  clubId: string,
  patch: {
    name?: string;
    description?: string | null;
    coverUrl?: string | null;
    visibility?: string;
    memberApproval?: boolean;
    maxMembers?: number | null;
    readingPace?: string | null;
    chaptersPerWeek?: number | null;
    genreTags?: string[] | null;
    currentBookId?: string | null;
  },
): Promise<clubsRepo.Club> {
  await requireModerator(db, clubId, actor.userId);
  assertAllowed(patch.name, patch.description, patch.readingPace, ...(patch.genreTags ?? []));
  const { currentBookId, ...rest } = patch;
  if (currentBookId !== undefined && currentBookId !== null) {
    const [exists] = await db
      .select({ id: books.id })
      .from(books)
      .where(eq(books.id, currentBookId));
    if (!exists) throw domainErrors.notFound("Book not found.");
    await clubsRepo.setCurrentBook(db, clubId, currentBookId);
  }
  if (currentBookId === null) await clubsRepo.setCurrentBook(db, clubId, null);
  const updated = await clubsRepo.updateClub(db, clubId, rest);
  if (!updated) throw domainErrors.notFound("Club not found.");
  return updated;
}

export async function deleteClub(
  db: Db,
  actor: EventActor,
  clubId: string,
  billing: SeatBilling,
): Promise<void> {
  const club = await requireClub(db, clubId);
  if (club.creatorId !== actor.userId) {
    throw domainErrors.forbidden("Only the club creator can delete it.");
  }
  if (club.publishedAt && club.priceCents && !club.cancelledAt) {
    throw domainErrors.conflict("A read with a price can only be finished or canceled.");
  }
  // An explicit creator action on their own club. Deleting an account instead hands the
  // club to another member (deleteAccount in account.ts).
  // Whatever its price is now, an order it once took is refunded and stopped before its rows go.
  await billing.closeReadBilling(clubId, "canceled");
  await clubsRepo.deleteClub(db, clubId);
}

export function canModerateRole(role: string | null | undefined): boolean {
  return membership.canModerate(role as ClubMemberRole);
}

export async function createThread(
  db: Db,
  actor: EventActor,
  clubId: string,
  input: {
    type?: string;
    title: string;
    bookId?: string;
    chapter?: string;
    hasSpoilers?: boolean;
    expiresAt?: number;
    body?: string;
  },
): Promise<{ thread: clubsRepo.ClubThread; clubId: string; live: LiveMessage }> {
  const m = await requireActive(db, clubId, actor.userId);
  if (membership.isMuted(m.mutedUntil, Date.now())) {
    throw domainErrors.forbidden("You are muted in this club.");
  }
  // An announcement notifies and pushes every member, so only moderators may post one.
  if (input.type === "announcement") await requireModerator(db, clubId, actor.userId);
  const club = await requireClub(db, clubId);
  assertAllowed(input.title, input.chapter, input.body);

  const thread = await clubsRepo.createThread(db, clubId, actor.userId, input);
  if (input.body) {
    await clubsRepo.createPost(db, thread.id, actor.userId, { content: input.body });
  }

  // Announcement threads notify every active member; discussion threads rely on the
  // live broadcast (no per-member notification, to keep the notification feed usable).
  if (thread.type === "announcement") {
    const recipientIds = await clubsRepo.listActiveMemberIds(db, clubId, actor.userId);
    await emit(db, "club.thread.announced", actor, {
      recipientIds,
      clubName: club.name,
      threadTitle: thread.title,
      threadId: thread.id,
    });
  }

  return { thread, clubId, live: { t: "thread", thread } };
}

export async function createPost(
  db: Db,
  actor: EventActor,
  threadId: string,
  input: { content: string; parentPostId?: string; hasSpoiler?: boolean },
): Promise<{ post: clubsRepo.ClubPost; clubId: string; live: LiveMessage }> {
  const thread = await clubsRepo.getThreadById(db, threadId);
  if (!thread || thread.isRemoved) throw domainErrors.notFound("Thread not found.");
  const m = await requireActive(db, thread.clubId, actor.userId);
  if (membership.isMuted(m.mutedUntil, Date.now())) {
    throw domainErrors.forbidden("You are muted in this club.");
  }
  assertAllowed(input.content);

  let parentAuthorId: string | null = null;
  if (input.parentPostId) {
    const parent = await clubsRepo.getPostById(db, input.parentPostId);
    if (!parent || parent.threadId !== threadId)
      throw domainErrors.notFound("Parent post not found.");
    parentAuthorId = parent.authorId;
  }

  const post = await clubsRepo.createPost(db, threadId, actor.userId, input);

  const notify: { userId: string; type: "thread_reply" | "post_reply" }[] = [];
  if (thread.authorId !== actor.userId)
    notify.push({ userId: thread.authorId, type: "thread_reply" });
  if (parentAuthorId && parentAuthorId !== actor.userId && parentAuthorId !== thread.authorId) {
    notify.push({ userId: parentAuthorId, type: "post_reply" });
  }
  if (notify.length > 0) {
    await emit(db, "club.post.created", actor, { notify, threadId, threadTitle: thread.title });
  }

  return { post, clubId: thread.clubId, live: { t: "post", post } };
}

export async function removePost(
  db: Db,
  actor: EventActor,
  postId: string,
  reason?: string,
): Promise<{ post: clubsRepo.ClubPost; clubId: string; live: LiveMessage }> {
  const post = await clubsRepo.getPostById(db, postId);
  if (!post) throw domainErrors.notFound("Post not found.");
  const thread = await clubsRepo.getThreadById(db, post.threadId);
  if (!thread) throw domainErrors.notFound("Thread not found.");
  if (post.authorId !== actor.userId) {
    await requireModerator(db, thread.clubId, actor.userId);
  } else {
    await requireActive(db, thread.clubId, actor.userId);
  }
  const removed = await clubsRepo.removePost(db, postId, actor.userId, reason);
  return {
    post: removed as clubsRepo.ClubPost,
    clubId: thread.clubId,
    live: { t: "notice", kind: "post_removed", postId, threadId: thread.id },
  };
}
