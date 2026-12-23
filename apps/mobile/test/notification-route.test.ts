import { describe, expect, it } from "vitest";
import { notificationRoute } from "../lib/notification-route";

describe("notificationRoute", () => {
  it("opens the thread a reply or an announcement is in", () => {
    for (const type of ["thread_reply", "post_reply", "mention", "announcement"]) {
      expect(notificationRoute({ type, data: { threadId: "t1" } })).toBe("/reads/thread/t1");
    }
    expect(notificationRoute({ type: "thread_reply", data: {} })).toBeNull();
  });

  it("opens the read or the book club for its own kinds, or the Clubs tab without an id", () => {
    expect(notificationRoute({ type: "club_request", data: { clubId: "r1" } })).toBe("/reads/r1");
    const club = { clubId: "c1", isClub: true };
    expect(notificationRoute({ type: "club_ownership", data: club })).toBe("/clubs/c1");
    expect(notificationRoute({ type: "poll", data: {} })).toBe("/(tabs)/reads");
  });

  it("opens the read for any kind that names one and has no screen of its own", () => {
    const data = { readId: "r1", chapterId: "ch1" };
    expect(notificationRoute({ type: "chapter_open", data })).toBe("/reads/r1/chapters/ch1");
    expect(notificationRoute({ type: "a_kind_added_later", data })).toBe("/reads/r1/chapters/ch1");
  });

  it("opens nothing for a kind it does not know that names no read", () => {
    expect(notificationRoute({ type: "a_kind_added_later", data: {} })).toBeNull();
    expect(notificationRoute({ type: "", data: { readId: 7 } })).toBeNull();
  });

  it("opens a liked list, and nothing for another liked thing", () => {
    const list = { targetType: "reading_list", targetId: "l1" };
    expect(notificationRoute({ type: "reaction", data: list })).toBe("/lists/l1");
    expect(notificationRoute({ type: "reaction", data: { targetType: "annotation" } })).toBeNull();
  });

  it("opens payouts on the phone, and the web's reports page for an admin", () => {
    const at = (page: string) => notificationRoute({ type: "payout_problem", data: { page } });
    expect(at("payouts")).toBe("/payouts");
    expect(at("admin/reports")).toBe("https://foxing.app/admin/reports");
  });

  it("opens a message notice on its conversation", () => {
    const data = { conversationId: "c1" };
    expect(notificationRoute({ type: "message", data })).toBe("/messages/c1");
    expect(notificationRoute({ type: "message_request", data })).toBe("/messages/c1");
    expect(notificationRoute({ type: "message", data: {} })).toBe("/messages");
  });
});
