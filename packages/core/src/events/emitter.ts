// emit(db, event, actor, payload) writes activity_events and/or notifications in one D1 batch. Events are emitted ONLY on core
// write paths, never by clients, so web and mobile feeds stay in parity.
import { and, inArray, ne } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { Db } from "../db";
import { bellAllows } from "../domain/push";
import { activityEvents, clubMembers, notifications } from "../schema";
import type { ActivityType, NotificationType } from "../enums";

export type EventActor = { userId: string; timezone?: string | null };

type ActivityWrite = {
  type: ActivityType;
  bookId?: string | null;
  targetId?: string | null;
  data: Record<string, unknown>;
  visibility?: string;
};

type NotificationWrite = {
  userId: string;
  type: NotificationType;
  title: string;
  body?: string | null;
  data?: Record<string, unknown> | null;
  /** A second write with the same key for the same person is dropped. */
  dedupeKey?: string;
  /** Shown in the app only: the reader's next daily message speaks for it, so no push or email of its own. */
  folded?: boolean;
};

export type EmitResult = {
  activity?: ActivityWrite;
  notifications?: NotificationWrite[];
};

export type EventHandlers = Record<string, (actor: EventActor, payload: unknown) => EmitResult>;

type MessageNotice = {
  toUserId: string;
  fromName: string;
  conversationId: string;
  sentAtMs: number;
};
const MESSAGE_NOTICE_MS = 15 * 60_000;

const handlers: EventHandlers = {
  "profile.onboarded": (_actor, payload) => {
    const { username } = payload as { username: string };
    return {
      activity: {
        type: "profile_onboarded",
        data: { username },
        visibility: "public",
      },
    };
  },

  "library.status.reading": (_actor, payload) => {
    const { bookId, title } = payload as { bookId: string; title: string };
    return { activity: { type: "started_book", bookId, data: { title }, visibility: "public" } };
  },

  "library.status.finished": (_actor, payload) => {
    const { bookId, title } = payload as { bookId: string; title: string };
    return { activity: { type: "finished_book", bookId, data: { title }, visibility: "public" } };
  },

  "goal.met": (actor, payload) => {
    const { goalId, target } = payload as { goalId: string; target: number };
    return {
      notifications: [
        {
          userId: actor.userId,
          type: "goal_met",
          title: "Goal reached",
          body: `You reached your goal of ${target} ${target === 1 ? "book" : "books"}.`,
          // Once for a goal at this target: a book shelved again as finished does not say it twice, a raised target can.
          dedupeKey: `goal:${goalId}:${target}`,
        },
      ],
    };
  },

  // (no DB reads), so the domain layer loads active members and hands them here.

  // A private club's join is never a public activity row: the feed would hand its id
  // and name to every follower.
  "club.member.joined": (_actor, payload) => {
    const { clubId, clubName, isPrivate } = payload as {
      clubId: string;
      clubName: string;
      isPrivate?: boolean;
    };
    if (isPrivate) return {};
    return {
      activity: { type: "joined_club", targetId: clubId, data: { clubName }, visibility: "public" },
    };
  },

  "club.join.requested": (_actor, payload) => {
    const { clubId, clubName, ownerId } = payload as {
      clubId: string;
      clubName: string;
      ownerId: string;
    };
    return {
      notifications: [
        {
          userId: ownerId,
          type: "club_request",
          title: "New join request",
          body: `Someone asked to join ${clubName}.`,
          data: { clubId },
        },
      ],
    };
  },

  "club.member.approved": (actor, payload) => {
    const { clubId, clubName, isPrivate, freed, toPay } = payload as {
      clubId: string;
      clubName: string;
      isPrivate?: boolean;
      freed?: boolean;
      toPay?: boolean;
    };
    const seat = freed
      ? `You are off the waiting list for ${clubName}.`
      : `Your seat in ${clubName} was approved.`;
    // A seat still to be paid for is not a seat yet, so nothing is posted of it.
    const activity: ActivityWrite | undefined =
      isPrivate || toPay
        ? undefined
        : { type: "joined_club", targetId: clubId, data: { clubName }, visibility: "public" };
    return {
      ...(activity ? { activity } : {}),
      notifications: [
        {
          userId: actor.userId,
          type: "club_approval",
          title: freed ? "A seat opened for you" : "Request approved",
          body: toPay ? `${seat} Pay within 72 hours to keep it.` : seat,
          data: { clubId },
        },
      ],
    };
  },

  "club.thread.announced": (_actor, payload) => {
    const { recipientIds, clubId, clubName, threadTitle, threadId } = payload as {
      recipientIds: string[];
      clubId: string;
      clubName: string;
      threadTitle: string;
      threadId: string;
    };
    return {
      notifications: recipientIds.map((userId) => ({
        userId,
        type: "announcement" as const,
        title: `New announcement in ${clubName}`,
        body: threadTitle,
        data: { threadId, clubId },
      })),
    };
  },

  "club.post.created": (_actor, payload) => {
    const { notify, clubId, threadId, threadTitle } = payload as {
      notify: { userId: string; type: "thread_reply" | "post_reply" }[];
      clubId: string;
      threadId: string;
      threadTitle: string;
    };
    return {
      notifications: notify.map((n) => ({
        userId: n.userId,
        type: n.type,
        title: n.type === "thread_reply" ? "New reply in your thread" : "Someone replied to you",
        body: threadTitle,
        data: { threadId, clubId },
      })),
    };
  },

  "club.poll.created": (_actor, payload) => {
    const { recipientIds, clubId, clubName, pollTitle, pollId } = payload as {
      recipientIds: string[];
      clubId: string;
      clubName: string;
      pollTitle: string;
      pollId: string;
    };
    return {
      notifications: recipientIds.map((userId) => ({
        userId,
        type: "poll" as const,
        title: `New poll in ${clubName}`,
        body: pollTitle,
        data: { pollId, clubId },
      })),
    };
  },

  "club.poll.closed": (_actor, payload) => {
    const { recipientIds, clubId, pollId, pollTitle, winner, isTie, result } = payload as {
      recipientIds: string[];
      clubId: string;
      pollId: string;
      pollTitle: string;
      winner: string | null;
      isTie?: boolean;
      result: unknown;
    };
    return {
      notifications: recipientIds.map((userId) => ({
        userId,
        type: "poll" as const,
        title: "Poll closed",
        body: isTie
          ? `${pollTitle}: it is a tie.`
          : winner
            ? `${pollTitle}: ${winner} won.`
            : `${pollTitle}: nobody voted.`,
        data: { pollId, clubId, result },
      })),
    };
  },

  "club.meeting.created": (_actor, payload) => {
    const { recipientIds, clubId, clubName, meetingTitle, meetingId } = payload as {
      recipientIds: string[];
      clubId: string;
      clubName: string;
      meetingTitle: string;
      meetingId: string;
    };
    return {
      notifications: recipientIds.map((userId) => ({
        userId,
        type: "meeting_reminder" as const,
        title: `New meeting in ${clubName}`,
        body: meetingTitle,
        data: { meetingId, clubId },
      })),
    };
  },

  // emit no event at all, so the domain never calls these for a private entry). The feed
  // resolver later filters by that stored visibility per viewer.

  "follow.created": (_actor, payload) => {
    // Notification to the followed user; there is no feed activity for a follow (the
    // followed user sees it as a new_follower item, sourced from notifications).
    const { followingId } = payload as { followingId: string; followerName?: string };
    return {
      notifications: [
        {
          userId: followingId,
          type: "new_follower",
          title: "New follower",
          body: "Someone started following you.",
        },
      ],
    };
  },

  // One-to-one messages. What was written stays in the conversation: a notice says only who wrote, so no message text reaches a
  // lock screen or an inbox. A request is told once; later messages once a quarter hour for each conversation.
  "message.requested": (_actor, payload) => {
    const { toUserId, fromName, conversationId } = payload as MessageNotice;
    return {
      notifications: [
        {
          userId: toUserId,
          type: "message_request",
          title: "Message request",
          body: `${fromName} would like to message you.`,
          data: { conversationId },
          dedupeKey: `message-request:${conversationId}`,
        },
      ],
    };
  },

  "message.sent": (_actor, payload) => {
    const { toUserId, fromName, conversationId, sentAtMs } = payload as MessageNotice;
    return {
      notifications: [
        {
          userId: toUserId,
          type: "message",
          title: "New message",
          body: `${fromName} sent you a message.`,
          data: { conversationId },
          dedupeKey: `message:${conversationId}:${Math.floor(sentAtMs / MESSAGE_NOTICE_MS)}`,
        },
      ],
    };
  },

  "diary.rated": (_actor, payload) => {
    const { bookId, title, ratingHalf, visibility, diaryId } = payload as {
      bookId: string;
      title: string;
      ratingHalf: number;
      visibility: string;
      diaryId: string;
    };
    return {
      activity: {
        type: "rated",
        bookId,
        targetId: diaryId,
        data: { title, ratingHalf },
        visibility,
      },
    };
  },

  "diary.reviewed": (_actor, payload) => {
    const { bookId, title, ratingHalf, visibility, diaryId } = payload as {
      bookId: string;
      title: string;
      ratingHalf: number | null;
      visibility: string;
      diaryId: string;
    };
    return {
      activity: {
        type: "reviewed",
        bookId,
        targetId: diaryId,
        data: { title, ratingHalf },
        visibility,
      },
    };
  },

  "list.created": (_actor, payload) => {
    // Only public lists reach here (the domain skips the emit for private lists).
    const { listId, title } = payload as { listId: string; title: string };
    return {
      activity: { type: "list_created", targetId: listId, data: { title }, visibility: "public" },
    };
  },

  // A read's own events. Titles name the read only: nothing a gate could hide is ever in a notification.
  "read.seat.confirmed": (actor, payload) => {
    const { readId, readTitle } = payload as { readId: string; readTitle: string };
    return {
      notifications: [
        {
          userId: actor.userId,
          type: "seat_confirmed",
          title: `You have a seat in ${readTitle}`,
          data: { readId },
          dedupeKey: `seat:${readId}`,
        },
      ],
    };
  },

  "read.seat.approved": (_actor, payload) => {
    const { userId, readId, readTitle } = payload as {
      userId: string;
      readId: string;
      readTitle: string;
    };
    return {
      notifications: [
        {
          userId,
          type: "seat_approved",
          title: `Your seat in ${readTitle} was approved`,
          data: { readId },
          dedupeKey: `seat:${readId}`,
        },
      ],
    };
  },

  "read.payment.problem": (_actor, payload) => {
    const { userId, readId, readTitle, orderId } = payload as {
      userId: string;
      readId: string;
      readTitle: string;
      orderId: string;
    };
    return {
      notifications: [
        {
          userId,
          type: "payment_problem",
          title: `A payment for ${readTitle} did not go through`,
          body: "Update your payment to keep your seat.",
          data: { readId, orderId },
        },
      ],
    };
  },

  "read.changed": (_actor, payload) => {
    const { recipientIds, readId, readTitle } = payload as {
      recipientIds: string[];
      readId: string;
      readTitle: string;
    };
    return {
      notifications: recipientIds.map((userId) => ({
        userId,
        type: "read_changed" as const,
        title: `The schedule changed in ${readTitle}`,
        data: { readId },
        folded: true,
      })),
    };
  },

  "read.canceled": (_actor, payload) => {
    const { recipientIds, readId, readTitle, refunded } = payload as {
      recipientIds: string[];
      readId: string;
      readTitle: string;
      refunded: boolean;
    };
    return {
      notifications: recipientIds.map((userId) => ({
        userId,
        type: "read_cancelled" as const, // codespell:ignore
        title: `${readTitle} was canceled`,
        body: refunded ? "Any refund you are due is on its way." : null,
        data: { readId },
        dedupeKey: `canceled:${readId}`,
      })),
    };
  },

  "reaction.created": (_actor, payload) => {
    // Notification to the target owner (never self; the domain drops self-reactions).
    const { ownerId, targetType, targetId, kind } = payload as {
      ownerId: string;
      targetType: string;
      targetId: string;
      kind: string;
    };
    return {
      notifications: [
        {
          userId: ownerId,
          type: "reaction",
          title: "New reaction",
          body: null,
          data: { targetType, targetId, kind },
        },
      ],
    };
  },
};

/** Leaves out what a reader's bell on that group quiets. A notification names its group as `clubId` or `readId`. */
async function pastTheBell(db: Db, all: NotificationWrite[]): Promise<NotificationWrite[]> {
  const groupOf = (n: NotificationWrite) =>
    (n.data?.clubId ?? n.data?.readId) as string | undefined;
  const groupIds = [...new Set(all.map(groupOf).filter((id) => id !== undefined))];
  if (groupIds.length === 0) return all;
  const quiet = await db
    .select({ clubId: clubMembers.clubId, userId: clubMembers.userId, notify: clubMembers.notify })
    .from(clubMembers)
    .where(and(inArray(clubMembers.clubId, groupIds), ne(clubMembers.notify, "all")));
  return all.filter((n) => {
    const bell = quiet.find((q) => q.clubId === groupOf(n) && q.userId === n.userId);
    return !bell || bellAllows(n.type, bell.notify);
  });
}

export async function emit(
  db: Db,
  event: string,
  actor: EventActor,
  payload?: unknown,
): Promise<void> {
  const handler = handlers[event];
  if (!handler) return; // unregistered events are a no-op in the skeleton

  const result = handler(actor, payload);
  const stmts: BatchItem<"sqlite">[] = [];
  const told = await pastTheBell(db, result.notifications ?? []);

  if (result.activity) {
    stmts.push(
      db.insert(activityEvents).values({
        userId: actor.userId,
        type: result.activity.type,
        bookId: result.activity.bookId ?? null,
        targetId: result.activity.targetId ?? null,
        data: result.activity.data,
        visibility: result.activity.visibility ?? "public",
      }),
    );
  }
  for (const n of told) {
    stmts.push(
      db
        .insert(notifications)
        .values({
          userId: n.userId,
          type: n.type,
          title: n.title,
          body: n.body ?? null,
          data: n.data ?? null,
          dedupeKey: n.dedupeKey ?? null,
          pushedAt: n.folded ? new Date() : null,
        })
        .onConflictDoNothing(),
    );
  }

  if (stmts.length === 0) return;
  await db.batch(stmts as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
}
