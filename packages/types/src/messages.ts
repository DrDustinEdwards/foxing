// One-to-one messages: between two adults who share a club or a read, off until each turns them on, begun by a request.
import type { NextCursor, ProfileSummary } from "./common";

/** Why this reader cannot write to that one right now. Null when they can. */
export type MessageBar =
  | "off" // the reader has not turned messages on
  | "adult" // the reader has not said they are 18 or older
  | "them" // the other reader does not take messages (off, under 18, gone, or a block either way): never said which
  | "apart" // the two share no club and no read
  | "waiting"; // the reader's request has not been answered; a declined one waits for good and is never told

/** `request_in` waits for this reader's answer; `request_out` is this reader's own request, not yet answered. */
export type ConversationState = "open" | "request_in" | "request_out";

export interface ConversationItem {
  id: string;
  with: ProfileSummary | null;
  state: ConversationState;
  /** Messages from the other reader since this reader last opened it. */
  unread: number;
  lastMessageAt: number;
}

export interface MessageItem {
  id: string;
  mine: boolean;
  body: string;
  createdAt: number;
  /** Only ever on the reader's own message: the check is holding it for a person, and the other reader has not seen it. */
  held?: true;
}

/** GET /messages. `on` and `adult` are the reader's own two switches; with either off the list still shows what was said before. */
export interface MessagesPage {
  on: boolean;
  adult: boolean;
  conversations: ConversationItem[];
  nextCursor: NextCursor;
}

/** GET /messages/:id. Opening it marks it read. Messages come newest first. */
export interface ConversationPage {
  conversation: ConversationItem;
  /** Why the reader cannot write here now; null when they can. */
  bar: MessageBar | null;
  messages: MessageItem[];
  nextCursor: NextCursor;
}

/** GET /messages/with/:userId: whether the reader can write to that person, and the conversation if there is one. */
export interface MessageWith {
  person: ProfileSummary;
  bar: MessageBar | null;
  conversationId: string | null;
}

/** GET /messages/people: the readers this one shares a club or a read with who take messages. */
export interface MessagePeople {
  people: ProfileSummary[];
}

export interface SendMessageInput {
  body: string;
}
export interface StartMessageInput extends SendMessageInput {
  toUserId: string;
}
