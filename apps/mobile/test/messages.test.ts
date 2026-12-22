import { messagesInOrder } from "@foxing/client/messages";
import type { ConversationPage, MessageItem } from "@foxing/types";
import { expect, it } from "vitest";
import { notificationRoute } from "../lib/notification-route";

const message = (id: string, createdAt: number): MessageItem => ({
  id,
  mine: false,
  body: id,
  createdAt,
});
const page = (messages: MessageItem[]) => ({ messages }) as ConversationPage;

it("reads a conversation oldest first, each message once, across the pages asked for", () => {
  const newest = page([message("d", 4), message("c", 3)]);
  // The first earlier page starts where the newest ended, and a message that arrived since can repeat.
  const earlier = [page([message("c", 3), message("b", 2)]), page([message("a", 1)])];
  expect(messagesInOrder(newest, earlier).map((m) => m.id)).toEqual(["a", "b", "c", "d"]);
  expect(messagesInOrder(newest).map((m) => m.id)).toEqual(["c", "d"]);
});

it("opens a message notice on its conversation", () => {
  const data = { conversationId: "c1" };
  expect(notificationRoute({ type: "message", data })).toBe("/messages/c1");
  expect(notificationRoute({ type: "message_request", data })).toBe("/messages/c1");
  expect(notificationRoute({ type: "message", data: {} })).toBe("/messages");
});
