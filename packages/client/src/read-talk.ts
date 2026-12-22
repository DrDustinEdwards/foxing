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

const talk = {
  chapters: (readId: string) => [...keys.readChapters, readId] as const,
  chapter: (readId: string, chapterId: string) =>
    [...keys.readChapters, readId, chapterId] as const,
  threads: (readId: string) => [...keys.reads, "threads", readId] as const,
  threadPages: [...keys.reads, "thread"] as const,
  thread: (threadId: string) => [...keys.reads, "thread", threadId] as const,
};

/** Where a thread or post write shows: the thread, the read's list of threads, and the chapter page that holds a chapter's thread. */
type Place = { readId: string; threadId?: string };
const shows = ({ readId, threadId }: Place) => [
  ...(threadId ? [talk.thread(threadId)] : []),
  talk.threads(readId),
  talk.chapters(readId),
  keys.readPages,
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

/** A read's general threads, or with `q` those that mention it. A chapter's own thread is on its chapter page. */
export function useReadThreads(readId: string, q?: string, enabled = true) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: [...talk.threads(readId), q ?? ""],
    enabled,
    queryFn: ({ pageParam }) =>
      api.get<W.ReadThreadsPage>(`/reads/${readId}/threads${qs({ cursor: pageParam, q })}`),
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

/** Further pages of a thread's posts; the first comes with the thread's page. */
export function useMorePosts(threadId: string, firstCursor: string | null) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: [...talk.thread(threadId), "more", firstCursor],
    enabled: firstCursor !== null,
    queryFn: ({ pageParam }) =>
      api.get<W.ReadThreadPage>(`/threads/${threadId}${qs({ cursor: pageParam })}`),
    initialPageParam: firstCursor,
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** The ratings readers shared with a read. `show` asks to see them before the viewer has finished the book. */
export function useReadRatings(readId: string, show = false) {
  const api = useApi();
  return useSeededQuery({
    queryKey: [...keys.reads, "ratings", readId, show],
    queryFn: () => api.get<W.ReadRatings>(`/reads/${readId}/ratings${show ? "?show=1" : ""}`),
  });
}

/** The viewer's rating of the read's book, shared with the read or kept to themselves. */
export function useShareRating() {
  const api = useApi();
  return useWrite<W.ShareRatingInput & { readId: string }>({
    write: ({ readId, ...input }) => api.put(`/reads/${readId}/rating`, input),
    invalidates: ({ readId }) => [[...keys.reads, "ratings", readId], keys.diary],
  });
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
    write: ({ threadId, content, parentPostId, hasSpoiler, imageKey }) =>
      api.post(`/threads/${threadId}/posts`, { content, parentPostId, hasSpoiler, imageKey }),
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
        api.patch(`/posts/${postId}`, { content, hasSpoiler }),
      invalidates: shows,
    },
  );
}

/** A reaction on a post, given or taken back: `kind` is one of POST_REACTIONS, or LEADER_REACTION from the people leading. "like" when left out. */
export function useLikePost() {
  const api = useApi();
  return useWrite<Required<Place> & { postId: string; on: boolean; kind?: W.PostReaction }>({
    write: ({ postId, on, kind = "like" }) => {
      const body = { targetType: "club_post", targetId: postId, kind };
      return on ? api.put("/reactions", body) : api.delete("/reactions", body);
    },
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

/** "Show me anyway": the chapter's talk opens without the chapter counting as finished. */
export function useRevealChapter() {
  const api = useApi();
  return useWrite<{ readId: string; chapterId: string }, { chapter: W.ReadChapterItem }>({
    write: ({ readId, chapterId }) => api.post(`/reads/${readId}/chapters/${chapterId}/reveal`),
    invalidates: ({ readId }) => [talk.chapters(readId), keys.readPages, keys.allAnnotations],
  });
}

// Polls and meetings are on the read's own page, so a vote or an answer shows there before the server's copy arrives.

/** A page with polls and meetings on it: a read's for a reader with a seat, or a book club's for a member. */
type TalkPage = Extract<W.ReadPage, { view: "seat" }> | W.BookClubMemberPage;
type AnyPage = W.ReadPage | W.BookClubPage;
type OfRead = { readId: string };
const readPage = () => [keys.readPages];

const isTalkOf = (page: AnyPage | undefined, readId: string): page is TalkPage =>
  !!page &&
  ((page.view === "seat" && page.read.id === readId) ||
    (page.view === "member" && page.club.id === readId));

function patchRead(readId: string, update: (page: TalkPage) => Pick<TalkPage, never>) {
  return patchAll<AnyPage>(keys.readPages, (page) =>
    isTalkOf(page, readId) ? { ...page, ...update(page) } : page,
  );
}
const patchPoll = (readId: string, pollId: string, update: (poll: W.ReadPoll) => W.ReadPoll) =>
  patchRead(readId, (page) => ({
    polls: page.polls.map((p) => (p.id === pollId ? update(p) : p)),
  }));
const patchMeeting = (readId: string, id: string, update: (m: W.ReadMeeting) => W.ReadMeeting) =>
  patchRead(readId, (page) => ({
    meetings: page.meetings.map((m) => (m.id === id ? update(m) : m)),
  }));

export function useCreatePoll() {
  const api = useApi();
  return useWrite<OfRead & W.CreatePollInput, { poll: W.ReadPoll }>({
    write: ({ readId, ...input }) => api.post(`/reads/${readId}/polls`, input),
    invalidates: readPage,
  });
}

export function useVotePoll() {
  const api = useApi();
  return useWrite<OfRead & { pollId: string; ranks: string[] }>({
    write: ({ pollId, ranks }) => api.post(`/polls/${pollId}/vote`, { ranks }),
    optimistic: ({ readId, pollId, ranks }) => [
      patchPoll(readId, pollId, (p) => {
        const tallies = { ...p.tallies };
        const before = p.myVote?.[0];
        if (before) tallies[before] = Math.max(0, (tallies[before] ?? 0) - 1);
        if (ranks[0]) tallies[ranks[0]] = (tallies[ranks[0]] ?? 0) + 1;
        return { ...p, tallies, myVote: ranks, voteCount: p.voteCount + (p.myVote ? 0 : 1) };
      }),
    ],
    invalidates: readPage,
  });
}

export function useClosePoll() {
  const api = useApi();
  return useWrite<OfRead & { pollId: string }>({
    write: ({ pollId }) => api.post(`/polls/${pollId}/close`),
    optimistic: ({ readId, pollId }) => [
      patchPoll(readId, pollId, (p) => ({ ...p, isClosed: true })),
    ],
    invalidates: readPage,
  });
}

export function useCreateMeeting() {
  const api = useApi();
  return useWrite<OfRead & W.CreateMeetingInput, { meeting: W.ReadMeeting }>({
    write: ({ readId, ...input }) => api.post(`/reads/${readId}/meetings`, input),
    invalidates: readPage,
  });
}

export function useCancelMeeting() {
  const api = useApi();
  return useWrite<OfRead & { meetingId: string }, { meeting: W.ReadMeeting }>({
    write: ({ meetingId }) => api.post(`/meetings/${meetingId}/cancel`),
    optimistic: ({ readId, meetingId }) => [
      patchMeeting(readId, meetingId, (m) => ({ ...m, isCancelled: true })),
    ],
    invalidates: readPage,
  });
}

export function useRsvp() {
  const api = useApi();
  return useWrite<OfRead & { meetingId: string; status: W.RsvpStatus }>({
    write: ({ meetingId, status }) => api.post(`/meetings/${meetingId}/rsvp`, { status }),
    optimistic: ({ readId, meetingId, status }) => [
      patchMeeting(readId, meetingId, (m) => {
        const rsvps = { ...m.rsvps };
        if (m.myRsvp) rsvps[m.myRsvp] = Math.max(0, rsvps[m.myRsvp] - 1);
        rsvps[status] += 1;
        return { ...m, rsvps, myRsvp: status };
      }),
    ],
    invalidates: readPage,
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
      case "tally":
        qc.setQueriesData<AnyPage>({ queryKey: keys.readPages }, (page) =>
          isTalkOf(page, readId)
            ? {
                ...page,
                polls: page.polls.map((p) =>
                  p.id === msg.pollId
                    ? { ...p, tallies: msg.tallies, isClosed: p.isClosed || !!msg.closed }
                    : p,
                ),
              }
            : page,
        );
        break;
      case "schedule":
      case "seat":
        again(keys.reads);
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
