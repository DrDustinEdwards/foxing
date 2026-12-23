// What a club's events write: joins, announcements, posts, polls and meetings. A handler reads no database, so the domain layer
// loads who is to be told and hands them here.
import { APPROVED_PAY_MS } from "../billing/config";
import type { ActivityWrite, EventHandlers } from "./emitter";

const POST_NOTICE = {
  thread_reply: "New reply in your thread",
  post_reply: "Someone replied to you",
  mention: "Someone mentioned you",
} as const;

export const clubHandlers = {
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
          body: toPay
            ? `${seat} Pay within ${APPROVED_PAY_MS / 3_600_000} hours to keep it.`
            : seat,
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
      notify: { userId: string; type: "thread_reply" | "post_reply" | "mention" }[];
      clubId: string;
      threadId: string;
      threadTitle: string;
    };
    return {
      notifications: notify.map((n) => ({
        userId: n.userId,
        type: n.type,
        title: POST_NOTICE[n.type],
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
    const { recipientIds, clubId, clubName, meetingTitle, meetingId, news } = payload as {
      recipientIds: string[];
      clubId: string;
      clubName: string;
      meetingTitle: string;
      meetingId: string;
      /** What happened to a meeting people already know of; without it the meeting is new. */
      news?: string;
    };
    return {
      notifications: recipientIds.map((userId) => ({
        userId,
        type: "meeting_reminder" as const,
        title: news ?? `New meeting in ${clubName}`,
        body: meetingTitle,
        data: { meetingId, clubId },
      })),
    };
  },
} satisfies EventHandlers;
