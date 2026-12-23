// One-to-one messages. What was written stays in the conversation: a notice says only who wrote, so no message text reaches a
// lock screen or an inbox. A request is told once; later messages once a quarter hour for each conversation.
import type { EmitResult, EventHandlers } from "./emitter";

type MessageNotice = {
  toUserId: string;
  fromName: string;
  conversationId: string;
  sentAtMs: number;
};
const MESSAGE_NOTICE_MS = 15 * 60_000;

function messageNotice(n: MessageNotice, isRequest: boolean): EmitResult {
  const turn = Math.floor(n.sentAtMs / MESSAGE_NOTICE_MS);
  return {
    notifications: [
      {
        userId: n.toUserId,
        type: isRequest ? "message_request" : "message",
        title: isRequest ? "Message request" : "New message",
        body: isRequest
          ? `${n.fromName} would like to message you.`
          : `${n.fromName} sent you a message.`,
        data: { conversationId: n.conversationId },
        dedupeKey: isRequest
          ? `message-request:${n.conversationId}`
          : `message:${n.conversationId}:${turn}`,
      },
    ],
  };
}

export const messageHandlers = {
  "message.requested": (_actor, payload) => messageNotice(payload as MessageNotice, true),
  "message.sent": (_actor, payload) => messageNotice(payload as MessageNotice, false),
} satisfies EventHandlers;
