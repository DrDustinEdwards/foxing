import { keptMessages } from "@foxing/client/messages";
import type { MessageItem } from "@foxing/types";
import { expect, it } from "vitest";
import { notificationRoute } from "../lib/notification-route";

const message = (id: string, createdAt: number): MessageItem => ({
  id,
  mine: false,
  body: id,
  createdAt,
});

it("keeps what new messages push off the newest page, and drops a deleted one", () => {
  const first = [message("c", 3), message("b", 2)];
  const pushed = keptMessages(first, [message("d", 4), message("c", 3)]);
  expect(pushed.map((m) => m.id).sort()).toEqual(["b", "c", "d"]);
  const deleted = keptMessages(pushed, [message("d", 4), message("b", 2)]);
  expect(deleted.map((m) => m.id).sort()).toEqual(["b", "d"]);
});

it("opens a message notice on its conversation", () => {
  const data = { conversationId: "c1" };
  expect(notificationRoute({ type: "message", data })).toBe("/messages/c1");
  expect(notificationRoute({ type: "message_request", data })).toBe("/messages/c1");
  expect(notificationRoute({ type: "message", data: {} })).toBe("/messages");
});
