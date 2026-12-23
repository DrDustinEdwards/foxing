// One-to-one messages (2 tables). A conversation is one row for a pair of readers, whichever of them wrote first; its first message
// is a request the other reader accepts or declines. Who may write to whom is domain/messages.ts.
import { index, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { cascadeFk, createdAt, idPk, ts } from "./_helpers";
import { user } from "./auth";

export const conversations = sqliteTable(
  "conversations",
  {
    id: idPk(),
    /** The pair, in the order of their ids, so two readers have one row however it began. */
    userA: cascadeFk("user_a", () => user.id),
    userB: cascadeFk("user_b", () => user.id),
    requestedBy: cascadeFk("requested_by", () => user.id),
    acceptedAt: ts("accepted_at"),
    declinedAt: ts("declined_at"),
    /** When each of the two last opened it: what is newer is unread. */
    seenA: ts("seen_a"),
    seenB: ts("seen_b"),
    lastMessageAt: ts("last_message_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("conversations_pair_uq").on(t.userA, t.userB),
    index("conversations_a_idx").on(t.userA, t.lastMessageAt),
    index("conversations_b_idx").on(t.userB, t.lastMessageAt),
    index("conversations_requested_by_idx").on(t.requestedBy),
  ],
);

export const messages = sqliteTable(
  "messages",
  {
    id: idPk(),
    conversationId: cascadeFk("conversation_id", () => conversations.id),
    senderId: cascadeFk("sender_id", () => user.id),
    body: text("body").notNull(),
    /** Set while the screen holds it for a person: only its sender sees it (domain/screen.ts). */
    heldAt: ts("held_at"),
    removedAt: ts("removed_at"),
    removedBy: text("removed_by").references(() => user.id, { onDelete: "set null" }),
    removedReason: text("removed_reason"),
    createdAt: createdAt(),
  },
  (t) => [
    index("messages_conversation_idx").on(t.conversationId, t.createdAt),
    index("messages_sender_idx").on(t.senderId),
  ],
);
