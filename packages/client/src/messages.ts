// One-to-one messages (messages.ts in @foxing/types). Its own entry, not part of the barrel: only the messages pages load it.
// A conversation has no live socket: an open one asks again every quarter minute, and whenever its window is looked at again.
import type * as W from "@foxing/types";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { qs, path } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useClockedQuery, useWrite } from "./query";

const one = (id: string) => [...keys.messages, "one", id] as const;
const ASK_AGAIN_MS = 15_000;

/** The reader's conversations and their two switches. */
export function useMessages<S extends W.MessagesPage | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useClockedQuery(
    {
      queryKey: [...keys.messages, "list"],
      queryFn: () => api.get<W.MessagesPage>("/messages"),
    },
    ASK_AGAIN_MS * 4,
    seed,
  );
}

/**
 * One conversation and its newest messages, marked read while it is open. A phone screen that another screen covers passes `live`
 * false: it stops asking, and marks nothing.
 */
export function useConversation<S extends W.ConversationPage | undefined = undefined>(
  id: string,
  seed?: S,
  live = true,
) {
  const api = useApi();
  const { fire: seen } = useWrite({
    write: () => api.post(path`/messages/${id}/seen`),
    invalidates: () => [keys.messages],
  });
  const query = useClockedQuery(
    {
      queryKey: one(id),
      queryFn: () => api.get<W.ConversationPage>(path`/messages/${id}`),
    },
    live && ASK_AGAIN_MS,
    seed,
  );
  const unread = (live && query.data?.conversation.unread) || 0;
  useEffect(() => {
    if (unread > 0) seen();
    // `seen` is a new function each render.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [unread, id]);
  return query;
}

/**
 * The pages after the first of a list whose first page keeps being asked for again. They start from the cursor the first page had
 * when the screen opened, so a new first page does not throw the loaded ones away. Shaped for a "show more" button.
 */
function useEarlier<P extends { nextCursor: W.NextCursor }>(
  key: readonly unknown[],
  cursor: W.NextCursor,
  get: (cursor: string | null) => Promise<P>,
) {
  const [from] = useState(cursor);
  const query = useInfiniteQuery({
    queryKey: [...key, "earlier"],
    enabled: false,
    queryFn: ({ pageParam }) => get(pageParam),
    initialPageParam: from,
    getNextPageParam: (last) => last.nextCursor,
  });
  return {
    pages: query.data?.pages ?? [],
    // Before the first ask, there is more if the first page ever said so.
    hasNextPage: query.data ? query.hasNextPage : from !== null || cursor !== null,
    isFetchingNextPage: query.isFetching,
    isFetchNextPageError: query.isError,
    fetchNextPage: () => (query.data ? query.fetchNextPage() : query.refetch()),
  };
}

const once = <T extends { id: string }>(rows: T[]) =>
  rows.filter((row, i) => rows.findIndex((x) => x.id === row.id) === i);

/** The reader's conversations past the first page: `conversations` is the whole list so far, and `more` loads the next page. */
export function useAllConversations(page: W.MessagesPage | undefined) {
  const api = useApi();
  const more = useEarlier([...keys.messages, "list"], page?.nextCursor ?? null, (cursor) =>
    api.get<W.MessagesPage>(`/messages${qs({ cursor })}`),
  );
  return {
    conversations: once([
      ...(page?.conversations ?? []),
      ...more.pages.flatMap((p) => p.conversations),
    ]),
    more,
  };
}

/**
 * The messages to keep when the newest page comes again: the page itself, and the kept ones older than it, which new messages
 * pushed off. A kept message as new as the page that the page no longer has was deleted, and goes.
 */
export function keptMessages(kept: W.MessageItem[], newest: W.MessageItem[]) {
  const from = Math.min(...newest.map((m) => m.createdAt));
  return [...kept.filter((m) => m.createdAt < from), ...newest];
}

/**
 * A conversation's messages as they are read, oldest first: its newest page, the earlier pages asked for, and what slid off the
 * newest page as new messages came. `more` loads the page before.
 */
export function useConversationMessages(page: W.ConversationPage) {
  const api = useApi();
  const id = page.conversation.id;
  const more = useEarlier(one(id), page.nextCursor, (cursor) =>
    api.get<W.ConversationPage>(path`/messages/${id}` + qs({ cursor })),
  );
  // The newest page is asked for again and again; what it had before is kept as it changes.
  const [last, setLast] = useState(page);
  const [kept, setKept] = useState(page.messages);
  if (last !== page) {
    setLast(page);
    // A page with nothing before it is the whole conversation.
    setKept(page.nextCursor ? keptMessages(kept, page.messages) : page.messages);
  }
  const messages = once([...kept, ...more.pages.flatMap((p) => p.messages)]).sort(
    (a, b) => a.createdAt - b.createdAt,
  );
  return { messages, more };
}

/** The readers this one can write to now. */
export function useMessagePeople(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: [...keys.messages, "people"],
    enabled,
    queryFn: () => api.get<W.MessagePeople>("/messages/people"),
  });
}

/** Whether the reader can write to that person, for a "Message" button beside their name. */
export function useMessageWith(userId: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: [...keys.messages, "with", userId],
    enabled,
    queryFn: () => api.get<W.MessageWith>(path`/messages/with/${userId}`),
  });
}

type Sent = { conversationId: string; message: W.MessageItem };

/** A first message to a reader: a request, or the next message when the two already talk. */
export function useStartMessage() {
  const api = useApi();
  return useWrite<W.StartMessageInput, Sent>({
    write: (input) => api.post("/messages", input),
    invalidates: () => [keys.messages],
  });
}

export function useSendMessage() {
  const api = useApi();
  return useWrite<{ conversationId: string; body: string }, Sent>({
    write: ({ conversationId, body }) => api.post(path`/messages/${conversationId}`, { body }),
    invalidates: () => [keys.messages],
  });
}

/** Yes or no to a request. */
export function useAnswerRequest() {
  const api = useApi();
  return useWrite<{ conversationId: string; accept: boolean }>({
    write: ({ conversationId, accept }) =>
      api.post(path`/messages/${conversationId}/${accept ? "accept" : "decline"}`),
    invalidates: () => [keys.messages],
  });
}

/** Takes the reader's own message back. */
export function useRemoveMessage() {
  const api = useApi();
  return useWrite<{ messageId: string }>({
    write: ({ messageId }) => api.delete(path`/messages/sent/${messageId}`),
    invalidates: () => [keys.messages],
  });
}

/** Messages on or off. On is also the reader's yes to the check reading what they send, which the switch says. */
export function useSetMessagesOn() {
  const api = useApi();
  return useWrite<{ on: boolean }, { on: boolean }>({
    write: (input) => api.put("/me/messages", input),
    invalidates: () => [keys.messages, keys.me],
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
  "When you turn messages on, you agree that Foxing's automated check reads each message you send before it is delivered. The check uses an AI model from Anthropic, and it holds a doubtful message for a person at Foxing to look at. Nobody at Foxing reads a message unless the check holds it or the reader it was sent to reports it. A report also shows up to five messages before it. Messages are not end-to-end encrypted.",
];

/** With nobody to write to. */
export const NOBODY_TO_MESSAGE =
  "Nobody yet. You can message a reader who shares a club or a read with you and has turned messages on.";
