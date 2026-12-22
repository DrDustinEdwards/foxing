// One-to-one messages (messages.ts in @foxing/types). Its own entry, not part of the barrel: only the messages pages load it.
// A conversation has no live socket: an open one asks again every quarter minute, and whenever its window is looked at again.
import type * as W from "@foxing/types";
import { focusManager, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useSeededQuery } from "capsomer/react/data";
import { useEffect } from "react";
import { qs } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useWrite } from "./query";

const all = ["messages"] as const;
const one = (id: string) => [...all, "one", id] as const;
const ASK_AGAIN_MS = 15_000;

/** Asks again on a clock while the page is in view (`live` is the phone's word that its screen is the one in front). */
function useAskAgain<Q extends { refetch: () => unknown }>(
  query: Q,
  everyMs: number,
  live = true,
): Q {
  const { refetch } = query;
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => {
      if (focusManager.isFocused()) void refetch();
    }, everyMs);
    return () => clearInterval(timer);
  }, [refetch, everyMs, live]);
  return query;
}

/** The reader's conversations and their two switches. */
export function useMessages<S extends W.MessagesPage | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useAskAgain(
    useSeededQuery(
      { queryKey: [...all, "list"], queryFn: () => api.get<W.MessagesPage>("/messages") },
      seed,
    ),
    ASK_AGAIN_MS * 4,
  );
}

/**
 * One conversation and its newest messages. Asking for it marks it read, so a phone screen that another screen covers passes
 * `live` false and it stops asking.
 */
export function useConversation<S extends W.ConversationPage | undefined = undefined>(
  id: string,
  seed?: S,
  live = true,
) {
  const api = useApi();
  return useAskAgain(
    useSeededQuery(
      { queryKey: one(id), queryFn: () => api.get<W.ConversationPage>(`/messages/${id}`) },
      seed,
    ),
    ASK_AGAIN_MS,
    live,
  );
}

/** Earlier messages, a page at a time; the newest page comes with the conversation. */
export function useEarlierMessages(id: string, firstCursor: string | null) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: [...one(id), "earlier", firstCursor],
    enabled: false,
    queryFn: ({ pageParam }) =>
      api.get<W.ConversationPage>(`/messages/${id}${qs({ cursor: pageParam })}`),
    initialPageParam: firstCursor,
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** The readers this one can write to now. */
export function useMessagePeople(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: [...all, "people"],
    enabled,
    queryFn: () => api.get<W.MessagePeople>("/messages/people"),
  });
}

/** Whether the reader can write to that person, for a "Message" button beside their name. */
export function useMessageWith(userId: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: [...all, "with", userId],
    enabled,
    queryFn: () => api.get<W.MessageWith>(`/messages/with/${userId}`),
  });
}

type Sent = { conversationId: string; message: W.MessageItem };

/** A first message to a reader: a request, or the next message when the two already talk. */
export function useStartMessage() {
  const api = useApi();
  return useWrite<W.StartMessageInput, Sent>({
    write: (input) => api.post("/messages", input),
    invalidates: () => [all],
  });
}

export function useSendMessage() {
  const api = useApi();
  return useWrite<{ conversationId: string; body: string }, Sent>({
    write: ({ conversationId, body }) => api.post(`/messages/${conversationId}`, { body }),
    invalidates: () => [all],
  });
}

/** Yes or no to a request. */
export function useAnswerRequest() {
  const api = useApi();
  return useWrite<{ conversationId: string; accept: boolean }>({
    write: ({ conversationId, accept }) =>
      api.post(`/messages/${conversationId}/${accept ? "accept" : "decline"}`),
    invalidates: () => [all],
  });
}

/** Takes the reader's own message back. */
export function useRemoveMessage() {
  const api = useApi();
  return useWrite<{ messageId: string }>({
    write: ({ messageId }) => api.delete(`/messages/sent/${messageId}`),
    invalidates: () => [all],
  });
}

/** Messages on or off. On is also the reader's yes to the check reading what they send, which the switch says. */
export function useSetMessagesOn() {
  const api = useApi();
  return useWrite<{ on: boolean }, { on: boolean }>({
    write: (input) => api.put("/me/messages", input),
    invalidates: () => [all, keys.me],
  });
}

/** Why the reader cannot write here, said to them. The other reader's side is one sentence whatever the cause. */
export const BAR_WORDS: Record<W.MessageBar, string> = {
  off: "Your messages are off. Turn them on to write.",
  adult: "Messages are for readers who are 18 or older.",
  them: "This reader does not take messages.",
  apart: "You can message only a reader who shares a club or a read with you.",
  waiting: "Your request has not been answered yet. You can write again once it is.",
};

/** Beside a conversation in the list; nothing for one that is open. */
export const STATE_WORDS: Record<W.ConversationState, string> = {
  open: "",
  request_in: "Wants to message you",
  request_out: "Request sent",
};

/**
 * Beside the switch while messages are off. Turning them on is the reader's yes to the automated check (Apple 5.1.2(i)), so the
 * second paragraph is shown wherever the switch is, with a way to the privacy page after it.
 */
export const MESSAGES_OFF_WORDS = [
  "A message is between you and one other reader who is 18 or older and shares a club or a read with you. Your first message to someone is a request they can accept or decline. Words only.",
  "When you turn messages on, you agree that Foxing's automated check reads each message you send before it is delivered. The check uses an AI model from Anthropic, and it holds a doubtful message for a person at Foxing to look at. Nobody at Foxing reads a message unless the check holds it or the reader it was sent to reports it. Messages are not end-to-end encrypted.",
];

/** With nobody to write to. */
export const NOBODY_TO_MESSAGE =
  "Nobody yet. You can message a reader who shares a club or a read with you and has turned messages on.";

/** A conversation's messages as they are read, oldest first: its newest page and the earlier ones asked for, each message once. */
export function messagesInOrder(page: W.ConversationPage, earlier: W.ConversationPage[] = []) {
  const all = [...page.messages, ...earlier.flatMap((p) => p.messages)];
  return all.filter((m, i) => all.findIndex((x) => x.id === m.id) === i).reverse();
}
