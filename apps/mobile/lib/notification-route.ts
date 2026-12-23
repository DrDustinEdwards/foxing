import type { Href } from "expo-router";
import { clubPath } from "./club-words";
import { webPage } from "./web-url";

/**
 * The phone screen a notification opens, from its type and `data`: a row on the notifications screen and a
 * tapped push carry the same two. Null when it points nowhere.
 */
export function notificationRoute(n: { type: string; data: Record<string, unknown> }): Href | null {
  const str = (k: string) => (typeof n.data[k] === "string" ? (n.data[k] as string) : null);
  switch (n.type) {
    case "thread_reply":
    case "post_reply":
    case "mention":
    case "announcement": {
      const threadId = str("threadId");
      return threadId ? `/reads/thread/${threadId}` : null;
    }
    case "club_approval":
    case "club_request":
    case "club_ownership":
    case "poll": {
      const clubId = str("clubId");
      if (!clubId) return "/(tabs)/reads";
      return n.data.isClub ? clubPath(clubId) : `/reads/${clubId}`;
    }
    case "meeting_reminder": {
      const meetingId = str("meetingId");
      return meetingId ? `/meetings/${meetingId}` : "/(tabs)/reads";
    }
    case "message":
    case "message_request": {
      const conversationId = str("conversationId");
      return conversationId ? `/messages/${conversationId}` : "/messages";
    }
    case "new_follower":
      return "/follows";
    case "goal_met":
      return "/goals";
    case "reaction": {
      const target = str("targetId");
      return str("targetType") === "reading_list" && target ? `/lists/${target}` : null;
    }
    default: {
      // Admins have no reports screen on the phone, so the web's opens.
      const page = str("page");
      if (page === "payouts") return "/payouts";
      if (page === "admin/reports") return webPage("admin/reports") as Href;
      // The read's own kinds (a chapter opening, a leader's note, a seat): the read is the club.
      const readId = str("readId");
      const chapterId = str("chapterId");
      if (readId && chapterId) return `/reads/${readId}/chapters/${chapterId}`;
      return readId ? `/reads/${readId}` : null;
    }
  }
}
