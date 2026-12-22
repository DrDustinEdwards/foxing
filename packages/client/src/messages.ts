// One-to-one messages (messages.ts in @foxing/types). Its own entry, not part of the barrel: only the messages pages load it.
// A conversation has no live socket: an open one asks again every quarter minute, and whenever its window is looked at again.
import type * as W from "@foxing/types";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useSeededQuery } from "capsomer/react/data";
import { useEffect } from "react";
import { qs } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useWrite } from "./query";

const all = ["messages"] as const;
const one = (id: string) => [...all, "one", id] as const;
const ASK_AGAIN_MS = 15_000;

/** Asks again on a clock while the page is in view. */
function useAskAgain<Q extends { refetch: () => unknown }>(query: Q, everyMs: number): Q {
  const { refetch } = query;
  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") void refetch();
    }, everyMs);
    return () => clearInterval(timer);
  }, [refetch, everyMs]);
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

/** One conversation and its newest messages. Opening it marks it read. */
export function useConversation<S extends W.ConversationPage | undefined = undefined>(
  id: string,
  seed?: S,
) {
  const api = useApi();
  return useAskAgain(
    useSeededQuery(
      { queryKey: one(id), queryFn: () => api.get<W.ConversationPage>(`/messages/${id}`) },
      seed,
    ),
    ASK_AGAIN_MS,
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
