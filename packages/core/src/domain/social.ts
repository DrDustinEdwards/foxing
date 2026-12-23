// Follows, close friends, reading lists and THE feed visibility resolver. Authorization and events live here, never in a client.
//
// FEED VISIBILITY CONTRACT: the follow and close-friends graphs are INDEPENDENT. For a viewer V and an event by A:
//   - public event:  shown IFF V follows A.
//   - friends event: shown IFF V is on A's close-friends list. Following A is NOT enough.
//   - private event: never shown to anyone (and the diary path emits none).
// The bug this prevents: "follows implies friends" leaking friends-only content to every
// follower. A plain follower must never see a friends-only event. resolveFeed is a PURE
// function so the whole matrix is unit-tested without D1.
import { getClubById, getMembership } from "../repositories/clubs";
import { isActiveMember } from "./membership";
import { decodeCursor, encodeCursor } from "@dustinedwards/site-runtime/d1";
import { eq, sql } from "drizzle-orm";
import type { ReadLiveMessage } from "@foxing/types";
import type { Db } from "../db";
import { emit, type EventActor } from "../events";
import { getBooksByIds } from "../repositories/catalog";
import * as companionRepo from "../repositories/companion";
import * as notificationsRepo from "../repositories/notifications";
import * as safetyRepo from "../repositories/safety";
import * as socialRepo from "../repositories/social";
import { activityEvents, user as authUser } from "../schema";
import type { CreateReportInput } from "../validators/social";
import { requireModerator } from "./club-guards";
import { feedLine } from "./diary";
import { DomainError, domainErrors } from "./errors";
import { readGate } from "./read-gate";
import { reportInCall } from "./video-rooms";
import { removeNote } from "./read-notes";
import { messageForReport } from "./messages";
import { removePost } from "./read-posts";
import * as readTalk from "./read-talk";
import { assertAllowed } from "./word-filter";

export type FeedItem =
  | { kind: "activity"; event: socialRepo.ActivityEvent }
  | { kind: "follower"; notification: notificationsRepo.Notification; createdAt: Date };

export type FeedInputs = {
  viewerId: string;
  followingIds: Iterable<string>; // authors V follows -> entitled to their PUBLIC events
  closeFriendAuthorIds: Iterable<string>; // authors whose close-friends list contains V
  events: socialRepo.ActivityEvent[];
};

export function resolveFeed(input: FeedInputs): socialRepo.ActivityEvent[] {
  const following = new Set(input.followingIds);
  const closeFriendOf = new Set(input.closeFriendAuthorIds);
  return input.events.filter((e) => {
    if (e.userId === input.viewerId) return false; // own activity is not a feed candidate
    switch (e.visibility) {
      case "public":
        return following.has(e.userId);
      case "friends":
        return closeFriendOf.has(e.userId);
      default:
        return false; // private (or any unknown value) is never visible
    }
  });
}

async function requireUser(db: Db, userId: string): Promise<void> {
  const [target] = await db
    .select({ id: authUser.id })
    .from(authUser)
    .where(eq(authUser.id, userId))
    .limit(1);
  if (!target) throw domainErrors.notFound("User not found.");
}

/** A block, either way, stops following and close friends, so neither list ever holds a blocked person. */
async function requireUnblocked(db: Db, actorId: string, userId: string): Promise<void> {
  await requireUser(db, userId);
  if (await safetyRepo.blockedPair(db, actorId, userId))
    throw domainErrors.notFound("User not found.");
}

export async function blockUser(db: Db, actor: EventActor, targetUserId: string): Promise<void> {
  if (targetUserId === actor.userId) throw domainErrors.validation("You cannot block yourself.");
  await requireUser(db, targetUserId);
  await safetyRepo.block(db, actor.userId, targetUserId);
}

/** A member of a writer's page sees what they pay for, open to the world or not; the page has no talk for the gate to answer by. */
async function paysThePage(db: Db, clubId: string, userId: string): Promise<boolean> {
  if (!(await getClubById(db, clubId))?.isWriter) return false;
  const seat = await getMembership(db, clubId, userId);
  return !!seat && isActiveMember(seat.status);
}

export async function report(db: Db, actor: EventActor, input: CreateReportInput): Promise<void> {
  if (input.targetType === "ai_answer") {
    // Nobody wrote it, so the report keeps the answer itself for the admin queue.
    const reportedText = await companionRepo.answerText(db, actor.userId, input.targetId);
    if (!reportedText) throw domainErrors.notFound("There is nothing here to report.");
    await safetyRepo.createReport(db, { ...input, reporterId: actor.userId, reportedText });
    return;
  }
  if (input.targetType === "video_call") return reportInCall(db, actor, input);
  const target = await safetyRepo.reported(db, input.targetType, input.targetId);
  // A link-only read, and what is written in a read, is reported only by someone who can see it.
  const seen =
    !target?.read ||
    (input.targetType === "read" && target.listed) ||
    !!(await readGate(db, actor.userId, target.read))?.talk ||
    (await paysThePage(db, target.read, actor.userId));
  if (!target || !seen) throw domainErrors.notFound("There is nothing here to report.");
  if (target.author === actor.userId) throw domainErrors.validation("You cannot report yourself.");
  // A message is reported only by the reader it was sent to, and the report keeps the few messages before it.
  const said =
    input.targetType === "message"
      ? await messageForReport(db, actor.userId, input.targetId)
      : target.text;
  if (input.targetType === "message" && !said)
    throw domainErrors.notFound("There is nothing here to report.");
  await safetyRepo.createReport(db, {
    ...input,
    reporterId: actor.userId,
    reportedUserId: target.author,
    clubId: target.read,
    reportedText: said?.slice(0, 20_000) ?? null,
  });
}

/**
 * A leader or co-leader answers a report from their read's queue: `remove` takes the post, thread or note down, `dismiss` lets it
 * stand. Either answers every open report on the same thing but one that a child is at risk, which is the admin's. Removing the person is the People list's, not this.
 */
export async function closeReadReport(
  db: Db,
  actor: EventActor,
  readId: string,
  reportId: string,
  action: "remove" | "dismiss",
): Promise<ReadLiveMessage | null> {
  await requireModerator(db, readId, actor.userId);
  const report = await safetyRepo.getReadReport(db, readId, reportId);
  if (!report) throw domainErrors.notFound("Report not found.");
  const live = action === "remove" ? await takeDown(db, actor.userId, report) : null;
  // Letting a piece stand also lets it through, if the screen was holding it.
  if (action === "dismiss") await safetyRepo.release(db, report);
  await safetyRepo.closeReportsOn(db, report, action === "remove" ? "actioned" : "dismissed");
  return live;
}

const REPORTED = "Reported, and removed by the read's leaders.";

/** What the read's room is told. Null when the thing had already gone: the report is still answered. */
async function takeDown(
  db: Db,
  userId: string,
  report: { targetType: string; targetId: string },
): Promise<ReadLiveMessage | null> {
  try {
    if (report.targetType === "club_post")
      return (await removePost(db, userId, report.targetId, REPORTED)).live;
    if (report.targetType === "club_thread")
      return (await readTalk.removeThread(db, userId, report.targetId, REPORTED)).live;
    const at = await removeNote(db, userId, report.targetId, REPORTED);
    return at ? { t: "note", chapterId: at.chapterId } : null;
  } catch (err) {
    if (err instanceof DomainError && err.code === "not_found") return null;
    throw err;
  }
}

export async function followUser(db: Db, actor: EventActor, targetUserId: string): Promise<void> {
  if (targetUserId === actor.userId) throw domainErrors.validation("You cannot follow yourself.");
  await requireUnblocked(db, actor.userId, targetUserId);

  const already = await socialRepo.isFollowing(db, actor.userId, targetUserId);
  await socialRepo.follow(db, actor.userId, targetUserId);
  // Notify only on a NEW edge, so re-follows do not spam the target.
  if (!already) {
    await emit(db, "follow.created", actor, { followingId: targetUserId });
  }
}

export async function unfollowUser(db: Db, actor: EventActor, targetUserId: string): Promise<void> {
  await socialRepo.unfollow(db, actor.userId, targetUserId);
}

export async function addCloseFriend(
  db: Db,
  actor: EventActor,
  targetUserId: string,
): Promise<void> {
  if (targetUserId === actor.userId) {
    throw domainErrors.validation("You cannot add yourself as a close friend.");
  }
  await requireUnblocked(db, actor.userId, targetUserId);
  await socialRepo.addCloseFriend(db, actor.userId, targetUserId);
}

export async function removeCloseFriend(
  db: Db,
  actor: EventActor,
  targetUserId: string,
): Promise<void> {
  await socialRepo.removeCloseFriend(db, actor.userId, targetUserId);
}

export async function createList(
  db: Db,
  actor: EventActor,
  input: Parameters<typeof socialRepo.createList>[2],
): Promise<socialRepo.ReadingList> {
  if (input.isPublic) assertAllowed(input.title, input.description);
  const list = await socialRepo.createList(db, actor.userId, input);
  if (list.isPublic) {
    await emit(db, "list.created", actor, { listId: list.id, title: list.title });
  }
  return list;
}

async function requireOwnedList(
  db: Db,
  actor: EventActor,
  listId: string,
): Promise<socialRepo.ReadingList> {
  const list = await socialRepo.getListById(db, listId);
  if (!list) throw domainErrors.notFound("List not found.");
  if (list.userId !== actor.userId) throw domainErrors.forbidden("This is not your list.");
  return list;
}

export async function updateList(
  db: Db,
  actor: EventActor,
  listId: string,
  patch: Parameters<typeof socialRepo.updateList>[2],
): Promise<socialRepo.ReadingList> {
  const before = await requireOwnedList(db, actor, listId);
  if (patch.isPublic ?? before.isPublic) {
    assertAllowed(patch.title, patch.description);
    // Going public, everything already in the list is checked too.
    if (!before.isPublic) {
      const notes = (await socialRepo.listBooks(db, listId, actor.userId)).map((b) => b.note);
      assertAllowed(patch.title ?? before.title, patch.description ?? before.description, ...notes);
    }
  }
  const updated = await socialRepo.updateList(db, listId, patch);
  if (!updated) throw domainErrors.notFound("List not found.");
  // The feed tells of a list once: its line follows the list, hidden while it is private.
  const told = await db
    .update(activityEvents)
    .set({
      visibility: updated.isPublic ? "public" : "private",
      data: sql`json_set(${activityEvents.data}, '$.title', ${updated.title})`,
    })
    .where(feedLine(updated))
    .returning({ id: activityEvents.id });
  if (updated.isPublic && !before.isPublic && told.length === 0) {
    await emit(db, "list.created", actor, { listId: updated.id, title: updated.title });
  }
  return updated;
}

export async function deleteList(db: Db, actor: EventActor, listId: string): Promise<void> {
  const list = await requireOwnedList(db, actor, listId);
  await socialRepo.deleteList(db, listId);
  await db.delete(activityEvents).where(feedLine(list));
}

export async function addBookToList(
  db: Db,
  actor: EventActor,
  listId: string,
  input: Parameters<typeof socialRepo.addBookToList>[2],
): Promise<socialRepo.ReadingListBook> {
  const list = await requireOwnedList(db, actor, listId);
  // The list's page shows catalog books only.
  if ((await getBooksByIds(db, [input.bookId])).length === 0)
    throw domainErrors.notFound("Book not found.");
  if (list.isPublic) assertAllowed(input.note);
  return socialRepo.addBookToList(db, listId, input);
}

export async function removeBookFromList(
  db: Db,
  actor: EventActor,
  listId: string,
  bookId: string,
): Promise<void> {
  await requireOwnedList(db, actor, listId);
  await socialRepo.removeBookFromList(db, listId, bookId);
}

/** `nextCursor` is site-runtime encodeCursor's `<ms>.<id>` of the last row, or null on the last page. */
export type FeedPage = { items: FeedItem[]; nextCursor: string | null };

export async function getFeed(
  db: Db,
  viewerId: string,
  opts: { cursor?: string | null; limit?: number } = {},
): Promise<FeedPage> {
  const limit = Math.min(opts.limit ?? 30, 33); // three times as many events are read, and a read stops at 100
  const cursor = decodeCursor(opts.cursor);
  const [followingIds, closeFriendAuthorIds] = await Promise.all([
    socialRepo.listFollowingIds(db, viewerId),
    socialRepo.listCloseFriendOfIds(db, viewerId),
  ]);

  const authorIds = [...new Set([...followingIds, ...closeFriendAuthorIds])];
  const [candidates, followerNotifs] = await Promise.all([
    socialRepo.listActivityByAuthors(db, viewerId, authorIds, { cursor, limit: limit * 3 }),
    notificationsRepo.listForUser(db, viewerId, { cursor, limit, type: "new_follower" }),
  ]);

  const visible = resolveFeed({ viewerId, followingIds, closeFriendAuthorIds, events: candidates });

  const items: FeedItem[] = [
    ...visible.map((event) => ({ kind: "activity" as const, event })),
    ...followerNotifs.map((notification) => ({
      kind: "follower" as const,
      notification,
      createdAt: notification.createdAt,
    })),
  ];
  items.sort((a, b) => compareKeys(keyOf(b), keyOf(a)));

  // Each source was read only down to its last row. Below the higher of those edges a full source may still hold
  // rows, so the page stops with that row and the next page starts after it. A page the visibility filter thinned keeps
  // paging instead of ending early.
  const edges = [
    candidates.length === limit * 3 ? candidates.at(-1) : undefined,
    followerNotifs.length === limit ? followerNotifs.at(-1) : undefined,
  ]
    .filter((row) => row !== undefined)
    .map((row) => ({ at: row.createdAt?.getTime() ?? 0, id: row.id }));
  const edge = edges.sort((a, b) => compareKeys(b, a))[0];
  const known = edge ? items.filter((item) => compareKeys(keyOf(item), edge) >= 0) : items;
  const page = known.slice(0, limit);
  const last = page.length === limit ? keyOf(page[page.length - 1]) : edge;
  return { items: page, nextCursor: last ? encodeCursor(last.at, last.id) : null };
}

type Key = { at: number; id: string };

function keyOf(item: FeedItem): Key {
  return item.kind === "activity"
    ? { at: item.event.createdAt?.getTime() ?? 0, id: item.event.id }
    : { at: item.createdAt?.getTime() ?? 0, id: item.notification.id };
}

function compareKeys(a: Key, b: Key): number {
  if (a.at !== b.at) return a.at - b.at;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Owner sees all; a close friend sees friends+public; everyone else public. */
export async function visibleVisibilitiesFor(
  db: Db,
  targetUserId: string,
  viewerId: string | null,
): Promise<string[]> {
  if (viewerId && viewerId === targetUserId) return ["private", "friends", "public"];
  if (viewerId && (await socialRepo.isCloseFriend(db, targetUserId, viewerId)))
    return ["friends", "public"];
  return ["public"];
}
