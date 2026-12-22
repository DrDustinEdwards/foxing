import { BAR_WORDS, messagesInOrder, STATE_WORDS } from "@foxing/client/messages";
import type { ConversationPage, MessageItem } from "@foxing/types";
import { expect, it } from "vitest";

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

it("never says why the other reader cannot be written to", () => {
  expect(BAR_WORDS.them).toBe("This reader does not take messages.");
  expect(STATE_WORDS.open).toBe("");
});
