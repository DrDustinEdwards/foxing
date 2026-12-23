// A read's talk: its chapter pages, threads and posts. Every answer comes through the server's gate, so a write refetches what it
// changed, and the read's socket carries ids only: an open screen refetches what the id names.
import { PING_FRAME, type ReadLiveMessage } from "@foxing/types";
import type * as W from "@foxing/types";
import {
  type InfiniteData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { patchAll, useLiveRoom, useSeededQuery } from "capsomer/react/data";
import { useState } from "react";
import { qs, path } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";
import { sendReaction, useWrite } from "./query";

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
      queryFn: () => api.get<W.ChapterPage>(path`/reads/${readId}/chapters/${chapterId}`),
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
        path`/reads/${readId}/chapters/${chapterId}/notes` + qs({ cursor: pageParam }),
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
      api.get<W.ReadThreadsPage>(path`/reads/${readId}/threads` + qs({ cursor: pageParam, q })),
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
      queryFn: () => api.get<W.ReadThreadPage>(path`/threads/${threadId}`),
    },
    seed,
  );
}

export function useCreateThread() {
  const api = useApi();
  return useWrite<W.CreateReadThreadInput & { readId: string }, { thread: W.ReadThreadItem }>({
    write: ({ readId, ...input }) => api.post(path`/reads/${readId}/threads`, input),
    invalidates: shows,
  });
}

export function useCreatePost() {
  const api = useApi();
  return useWrite<W.CreatePostInput & Required<Place>, { post: W.ReadPostItem }>({
    write: ({ threadId, content, parentPostId, hasSpoiler, imageKey }) =>
      api.post(path`/threads/${threadId}/posts`, { content, parentPostId, hasSpoiler, imageKey }),
    invalidates: shows,
  });
}

/** A post in a chapter's own thread, behind that chapter's lock. */
export function useCreateChapterPost() {
  const api = useApi();
  return useWrite<
    W.CreatePostInput & { readId: string; chapterId: string },
    { post: W.ReadPostItem; threadId: string }
  >({
    write: ({ readId, chapterId, ...input }) =>
      api.post(path`/reads/${readId}/chapters/${chapterId}/posts`, input),
    invalidates: ({ readId }) => shows({ readId }),
  });
}

export function useRemoveThread() {
  const api = useApi();
  return useWrite<Required<Place> & W.RemoveInput>({
    write: ({ threadId, reason }) =>
      api.delete(path`/threads/${threadId}`, reason ? { reason } : undefined),
    invalidates: shows,
  });
}

export function usePinThread() {
  const api = useApi();
  return useWrite<Required<Place> & { on: boolean }>({
    write: ({ threadId, on }) => api.put(path`/threads/${threadId}/pin`, { on }),
    invalidates: shows,
  });
}

/** The post leaves the open thread at once, wherever that thread is shown. */
const withoutPost = (postId: string) => {
  const drop = (page: W.ReadThreadPage) => ({
    ...page,
    posts: page.posts.filter((p) => p.id !== postId),
  });
  return [
    // Under the thread's own page are the further ones asked for (post-edits.ts), several to an entry.
    patchAll<W.ReadThreadPage | InfiniteData<W.ReadThreadPage>>(talk.threadPages, (data) =>
      "pages" in data ? { ...data, pages: data.pages.map(drop) } : drop(data),
    ),
  ];
};

export function useRemovePost() {
  const api = useApi();
  return useWrite<Required<Place> & W.RemoveInput & { postId: string }>({
    write: ({ postId, reason }) =>
      api.delete(path`/posts/${postId}`, reason ? { reason } : undefined),
    optimistic: ({ postId }) => withoutPost(postId),
    invalidates: shows,
  });
}

/** A reaction on a post, given or taken back: `kind` is one of POST_REACTIONS, or LEADER_REACTION from the people leading. "like" when left out. */
export function useLikePost() {
  const api = useApi();
  return useWrite<Required<Place> & { postId: string; on: boolean; kind?: W.PostReaction }>({
    write: ({ postId, on, kind = "like" }) =>
      sendReaction(api, on, { targetType: "club_post", targetId: postId, kind }),
    invalidates: shows,
  });
}

export function usePinPost() {
  const api = useApi();
  return useWrite<Required<Place> & { postId: string; on: boolean }>({
    write: ({ postId, on }) => api.put(path`/posts/${postId}/pin`, { on }),
    invalidates: shows,
  });
}

/** "Show me anyway": the chapter's talk opens without the chapter counting as finished. */
export function useRevealChapter() {
  const api = useApi();
  return useWrite<{ readId: string; chapterId: string }, { chapter: W.ReadChapterItem }>({
    write: ({ readId, chapterId }) => api.post(path`/reads/${readId}/chapters/${chapterId}/reveal`),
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
    write: ({ readId, ...input }) => api.post(path`/reads/${readId}/polls`, input),
    invalidates: readPage,
  });
}

export function useVotePoll() {
  const api = useApi();
  return useWrite<OfRead & { pollId: string; ranks: string[] }>({
    write: ({ pollId, ranks }) => api.post(path`/polls/${pollId}/vote`, { ranks }),
    optimistic: ({ readId, pollId, ranks }) => [
      patchPoll(readId, pollId, (p) => {
        // What a ballot counts toward while the poll is open: every choice of a pick-several ballot, else its first.
        const counted = (ballot: string[]) => new Set(p.maxChoices ? ballot : ballot.slice(0, 1));
        const tallies = { ...p.tallies };
        for (const id of counted(p.myVote ?? [])) tallies[id] = Math.max(0, (tallies[id] ?? 0) - 1);
        for (const id of counted(ranks)) tallies[id] = (tallies[id] ?? 0) + 1;
        return { ...p, tallies, myVote: ranks, voteCount: p.voteCount + (p.myVote ? 0 : 1) };
      }),
    ],
    invalidates: readPage,
  });
}

export function useClosePoll() {
  const api = useApi();
  return useWrite<OfRead & { pollId: string }>({
    write: ({ pollId }) => api.post(path`/polls/${pollId}/close`),
    optimistic: ({ readId, pollId }) => [
      patchPoll(readId, pollId, (p) => ({ ...p, isClosed: true })),
    ],
    invalidates: readPage,
  });
}

export function useCreateMeeting() {
  const api = useApi();
  return useWrite<OfRead & W.CreateMeetingInput, { meeting: W.ReadMeeting }>({
    write: ({ readId, ...input }) => api.post(path`/reads/${readId}/meetings`, input),
    invalidates: readPage,
  });
}

export function useUpdateMeeting() {
  const api = useApi();
  return useWrite<{ meetingId: string } & W.UpdateMeetingInput, { meeting: W.ReadMeeting }>({
    write: ({ meetingId, ...input }) => api.patch(path`/meetings/${meetingId}`, input),
    invalidates: readPage,
  });
}

export function useCancelMeeting() {
  const api = useApi();
  return useWrite<
    OfRead & { meetingId: string; scope?: W.MeetingScope },
    { meeting: W.ReadMeeting }
  >({
    write: ({ meetingId, scope }) => api.post(path`/meetings/${meetingId}/cancel`, { scope }),
    optimistic: ({ readId, meetingId }) => [
      patchMeeting(readId, meetingId, (m) => ({ ...m, isCancelled: true })),
    ],
    invalidates: readPage,
  });
}

/** An answer; `bringing` says what the person brings. The page asks again after, since a full meeting answers "waitlisted". */
export function useRsvp() {
  const api = useApi();
  return useWrite<
    {
      meetingId: string;
      status: W.RsvpAnswer;
      bringing?: string | null;
    },
    { status: W.RsvpStatus }
  >({
    write: ({ meetingId, status, bringing }) =>
      api.post(path`/meetings/${meetingId}/rsvp`, { status, bringing }),
    invalidates: readPage,
  });
}

export function useMarkAttended() {
  const api = useApi();
  return useWrite<OfRead & { meetingId: string; userId: string; attended: boolean }>({
    write: ({ meetingId, userId, attended }) =>
      api.post(path`/meetings/${meetingId}/attended`, { userId, attended }),
    invalidates: readPage,
  });
}

/** The meeting's own thread, made on first use. */
export function useMeetingThread() {
  const api = useApi();
  return useWrite<OfRead & { meetingId: string }, { threadId: string }>({
    write: ({ meetingId }) => api.post(path`/meetings/${meetingId}/thread`),
    invalidates: readPage,
  });
}

/** What a meeting here can discuss: reads and their chapters. Asked only once the form is open. */
export function useMeetingReads(readId: string, enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: [...keys.reads, "meeting-reads", readId],
    queryFn: () => api.get<{ reads: W.MeetingRead[] }>(path`/reads/${readId}/meeting-reads`),
    enabled,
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
        for (const key of shows({ readId, threadId: msg.threadId })) again(key);
        break;
      case "post":
        // Busy clubs post often: only what holds the thread is asked for again, not the whole read's page.
        again(talk.thread(msg.threadId));
        again(talk.threads(readId));
        if (msg.chapterId) again(talk.chapter(readId, msg.chapterId));
        break;
      case "note":
        again(talk.chapter(readId, msg.chapterId));
        again(keys.meetings);
        again(keys.allAnnotations);
        break;
      case "tally": {
        const [queryKey, update] = patchPoll(readId, msg.pollId, (p) => ({
          ...p,
          tallies: msg.tallies,
          isClosed: p.isClosed || !!msg.closed,
        }));
        qc.setQueriesData({ queryKey }, update);
        break;
      }
      case "schedule":
      case "seat":
        again(keys.reads);
        break;
    }
  };
  const { connected } = useLiveRoom(readId, (id) => api.socket(path`/reads/${id}/live`), {
    onMessage,
    onDrop: () => setPresence([]),
    ping: PING_FRAME,
  });

  // The list holds the reader too, once however many devices they are on.
  return { presence, others: Math.max(0, presence.length - 1), connected };
}

// For post-edits.ts, which is this file's own and outside the barrel.
export { talk as talkKeys, shows as talkShows };
export type { Place as TalkPlace };
