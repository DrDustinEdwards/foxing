// What only an open thread needs: further pages of posts, editing a post, and sending its picture. Its own entry, outside the barrel,
// so every other page does not load it.
import type * as W from "@foxing/types";
import { useInfiniteQuery } from "@tanstack/react-query";
import { qs, path } from "./http";
import { useApi } from "./provider";
import { useWrite } from "./query";
import { talkKeys as talk, talkShows as shows, type TalkPlace as Place } from "./read-talk";

/** Further pages of a thread's posts; the first comes with the thread's page. */
export function useMorePosts(threadId: string, firstCursor: string | null) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: [...talk.thread(threadId), "more", firstCursor],
    enabled: firstCursor !== null,
    queryFn: ({ pageParam }) =>
      api.get<W.ReadThreadPage>(path`/threads/${threadId}` + qs({ cursor: pageParam })),
    initialPageParam: firstCursor,
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** Sends a post's picture ahead of the post; `imageKey` then goes on useCreatePost. Redraw it first (the apps do) so it is small. */
export function useSendPostPhoto() {
  const api = useApi();
  return useWrite<Blob, { imageKey: string }>({
    write: (photo) => api.post("/posts/photos", photo),
  });
}

export function useEditPost() {
  const api = useApi();
  return useWrite<Required<Place> & W.EditPostInput & { postId: string }, { post: W.ReadPostItem }>(
    {
      write: ({ postId, content, hasSpoiler }) =>
        api.patch(path`/posts/${postId}`, { content, hasSpoiler }),
      invalidates: shows,
    },
  );
}
