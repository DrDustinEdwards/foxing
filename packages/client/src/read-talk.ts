// A read's talk: its chapter pages, threads and posts. Every answer comes through the server's gate, so a write refetches what it
// changed, and the read's socket carries ids only: an open screen refetches what the id names.
import { PING_FRAME, type ReadLiveMessage } from "@foxing/types";
import type * as W from "@foxing/types";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { patchAll, useLiveRoom, useSeededQuery } from "capsomer/react/data";
import { useState } from "react";
import { qs } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useWrite } from "./query";

// Under the same root as the read's own pages, so a write that refetches every read view reaches these too.
const READS = ["reads"] as const;
const talk = {
  chapters: (readId: string) => [...READS, "chapter", readId] as const,
  chapter: (readId: string, chapterId: string) => [...READS, "chapter", readId, chapterId] as const,
  threads: (readId: string) => [...READS, "threads", readId] as const,
  threadPages: [...READS, "thread"] as const,
  thread: (threadId: string) => [...READS, "thread", threadId] as const,
};

/** Where a thread or post write shows: the thread, the read's list of threads, and the chapter page that holds a chapter's thread. */
type Place = { readId: string; threadId?: string };
const shows = ({ readId, threadId }: Place) => [
  ...(threadId ? [talk.thread(threadId)] : []),
  talk.threads(readId),
  talk.chapters(readId),
];

export function useChapterPage<S extends W.ChapterPage | undefined = undefined>(
  readId: string,
  chapterId: string,
  seed?: S,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: talk.chapter(readId, chapterId),
      queryFn: () => api.get<W.ChapterPage>(`/reads/${readId}/chapters/${chapterId}`),
    },
    seed,
  );
}

/** Further pages of a chapter's group notes; the first comes with the chapter page. */
export function useChapterNotes(readId: string, chapterId: string, firstCursor: string | null) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: [...talk.chapter(readId, chapterId), "notes", firstCursor],
    enabled: firstCursor !== null,
    queryFn: ({ pageParam }) =>
      api.get<W.ReadNotesPage>(
        `/reads/${readId}/chapters/${chapterId}/notes${qs({ cursor: pageParam })}`,
      ),
    initialPageParam: firstCursor,
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** A read's general threads. A chapter's own thread is on its chapter page. */
export function useReadThreads(readId: string) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: talk.threads(readId),
    queryFn: ({ pageParam }) =>
      api.get<W.ReadThreadsPage>(`/reads/${readId}/threads${qs({ cursor: pageParam })}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useThreadPage<S extends W.ReadThreadPage | undefined = undefined>(
  threadId: string,
  seed?: S,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: talk.thread(threadId),
      queryFn: () => api.get<W.ReadThreadPage>(`/threads/${threadId}`),
    },
    seed,
  );
}

export function useCreateThread() {
  const api = useApi();
  return useWrite<W.CreateReadThreadInput & { readId: string }, { thread: W.ReadThreadItem }>({
    write: ({ readId, ...input }) => api.post(`/reads/${readId}/threads`, input),
    invalidates: shows,
  });
}

export function useCreatePost() {
  const api = useApi();
  return useWrite<W.CreatePostInput & Required<Place>, { post: W.ReadPostItem }>({
    write: ({ threadId, content, parentPostId, hasSpoiler }) =>
      api.post(`/threads/${threadId}/posts`, { content, parentPostId, hasSpoiler }),
    invalidates: shows,
  });
}

export function useRemoveThread() {
  const api = useApi();
  return useWrite<Required<Place> & W.RemoveInput>({
    write: ({ threadId, reason }) =>
      api.delete(`/threads/${threadId}`, reason ? { reason } : undefined),
    invalidates: shows,
  });
}

export function usePinThread() {
  const api = useApi();
  return useWrite<Required<Place> & { on: boolean }>({
    write: ({ threadId, on }) => api.put(`/threads/${threadId}/pin`, { on }),
    invalidates: shows,
  });
}

/** The post leaves the open thread at once, wherever that thread is shown. */
const withoutPost = (postId: string) => [
  patchAll<W.ReadThreadPage>(talk.threadPages, (page) => ({
    ...page,
    posts: page.posts.filter((p) => p.id !== postId),
  })),
];

export function useRemovePost() {
  const api = useApi();
  return useWrite<Required<Place> & W.RemoveInput & { postId: string }>({
    write: ({ postId, reason }) => api.delete(`/posts/${postId}`, reason ? { reason } : undefined),
    optimistic: ({ postId }) => withoutPost(postId),
    invalidates: shows,
  });
}

export function usePinPost() {
  const api = useApi();
  return useWrite<Required<Place> & { postId: string; on: boolean }>({
    write: ({ postId, on }) => api.put(`/posts/${postId}/pin`, { on }),
    invalidates: shows,
  });
}

/**
 * A read's socket while readId is set; the server refuses anyone without a seat. A message names what changed and the screens
 * showing it ask again, so nothing a reader may not see is ever sent down it.
 */
export function useReadLive(readId: string | null) {
  const api = useApi();
  const qc = useQueryClient();
  const [presence, setPresence] = useState<string[]>([]);
  const again = (queryKey: readonly unknown[]) => void qc.invalidateQueries({ queryKey });

  const onMessage = (data: string) => {
    let msg: ReadLiveMessage;
    try {
      msg = JSON.parse(data) as ReadLiveMessage;
    } catch (err) {
      console.error("Dropped a malformed live frame", err);
      return;
    }
    if (!readId) return;
    switch (msg.t) {
      case "presence":
        setPresence(msg.users);
        break;
      case "thread":
      case "post":
        for (const key of shows({ readId, threadId: msg.threadId })) again(key);
        break;
      case "note":
        again(talk.chapter(readId, msg.chapterId));
        again(keys.allAnnotations);
        break;
      case "schedule":
      case "seat":
      case "tally":
        again(READS);
        break;
    }
  };
  const { connected } = useLiveRoom(readId, (id) => api.socket(`/reads/${id}/live`), {
    onMessage,
    onDrop: () => setPresence([]),
    ping: PING_FRAME,
  });

  return { presence, connected };
}
