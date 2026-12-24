// Follow and close-friend toggles patch every open screen that shows them, so a toggle never reloads the page.
import type * as W from "@foxing/types";
import { type InfiniteData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { qs, path } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";
import { patch, patchAll, useSeededQuery } from "capsomer/react/data";
import { sendReaction, useWrite } from "./query";

export function useFeed<S extends W.FeedPage | undefined = undefined>(
  cursor: string | null,
  seed?: S,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: [...keys.feed, cursor],
      queryFn: () => api.get<W.FeedPage>(`/feed${qs({ cursor })}`),
    },
    seed,
  );
}

export function useFeedPages() {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: [...keys.feed, "pages"],
    queryFn: ({ pageParam }) => api.get<W.FeedPage>(`/feed${qs({ cursor: pageParam })}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** The newest few from people the reader follows; the feed also carries "started following you" rows, which are not. */
export const fromFollowed = (rows: W.FeedRow[]) =>
  rows.filter((r) => r.kind === "activity").slice(0, 3);

export function activityText(row: { type: string; data: Record<string, unknown> }): string {
  const title = typeof row.data.title === "string" ? row.data.title : "a book";
  switch (row.type) {
    case "finished_book":
      return `finished ${title}`;
    case "started_book":
      return `started reading ${title}`;
    case "reviewed":
      return `reviewed ${title}`;
    case "rated":
      return `rated ${title}`;
    case "highlighted":
      return `highlighted a passage in ${title}`;
    case "joined_club":
      return "joined a club";
    case "list_created":
      return `created a list${typeof row.data.title === "string" ? `: ${row.data.title}` : ""}`;
    case "profile_onboarded":
      return "joined Foxing";
    default:
      return row.type.replace(/_/g, " ");
  }
}

export function useProfilePage<S extends W.ProfilePage | undefined = undefined>(
  username: string,
  seed?: S,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.profile(username),
      queryFn: () => api.get<W.ProfilePage>(path`/u/${username}`),
    },
    seed,
  );
}

/** One of the reader's lists of people, a page at a time; `first` is the page the server already sent. */
export function usePeople(list: W.PeopleList, first?: W.PeoplePage) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: keys.peopleList(list),
    queryFn: ({ pageParam }) => api.get<W.PeoplePage>(`/people${qs({ list, cursor: pageParam })}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    ...(first && { initialData: { pages: [first], pageParams: [null] } }),
  });
}

/** Changes one person wherever they stand in the loaded lists. */
const patchPerson = (
  userId: string,
  change: Partial<Pick<W.PeoplePage["people"][number], "isFollowing" | "isClose">>,
) =>
  patchAll<InfiniteData<W.PeoplePage>>(keys.people, (all) => ({
    ...all,
    pages: all.pages.map((page) => ({
      ...page,
      people: page.people.map((p) => (p.id === userId ? { ...p, ...change } : p)),
    })),
  }));

export function useDiary<S extends W.DiaryEntry[] | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.diary,
      queryFn: () => api.get<{ entries: W.DiaryEntry[] }>("/diary").then((r) => r.entries),
    },
    seed,
  );
}

export function useRecap(year: number) {
  const api = useApi();
  return useQuery({
    queryKey: keys.recap(year),
    queryFn: () => api.get<W.RecapPage>(path`/recap/${year}`),
  });
}

export function useMyLists<S extends W.MyList[] | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useSeededQuery(
    { queryKey: keys.myLists, queryFn: () => api.get<W.MyList[]>("/lists") },
    seed,
  );
}

export function useListPage<S extends W.ListPage | undefined = undefined>(id: string, seed?: S) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.list(id),
      queryFn: () => api.get<W.ListPage>(path`/lists/${id}`),
    },
    seed,
  );
}

function patchProfile(
  userId: string,
  update: (p: W.ProfilePage & { isPrivate: false }) => W.ProfilePage,
) {
  return patchAll<W.ProfilePage>(keys.profiles, (page) =>
    !page.isPrivate && page.profile.id === userId ? update(page) : page,
  );
}

export function useFollow() {
  const api = useApi();
  return useWrite<{ userId: string; on: boolean }>({
    write: ({ userId, on }) =>
      on ? api.put(path`/follows/${userId}`) : api.delete(path`/follows/${userId}`),
    optimistic: ({ userId, on }) => [
      patchProfile(userId, (p) =>
        p.isFollowing === on
          ? p
          : { ...p, isFollowing: on, followerCount: Math.max(0, p.followerCount + (on ? 1 : -1)) },
      ),
      patchPerson(userId, { isFollowing: on }),
    ],
    invalidates: () => [keys.profiles, keys.people, keys.feed, keys.writers],
  });
}

export function useCloseFriend() {
  const api = useApi();
  return useWrite<{ userId: string; on: boolean }>({
    write: ({ userId, on }) =>
      on ? api.put(path`/close-friends/${userId}`) : api.delete(path`/close-friends/${userId}`),
    optimistic: ({ userId, on }) => [
      patchProfile(userId, (p) => ({ ...p, viewerHasAsCloseFriend: on })),
      patchPerson(userId, { isClose: on }),
    ],
    invalidates: () => [keys.profiles, keys.people],
  });
}

/** The people the reader has blocked, newest first. */
export function useBlocks() {
  const api = useApi();
  return useQuery({
    queryKey: keys.blocks,
    queryFn: () => api.get<{ blocked: W.ProfileSummary[] }>("/blocks").then((r) => r.blocked),
  });
}

/** Refetches every open screen that shows other people's writing. */
export function useBlock() {
  const api = useApi();
  return useWrite<{ userId: string; on: boolean }>({
    write: ({ userId, on }) =>
      on ? api.post(path`/blocks/${userId}`) : api.delete(path`/blocks/${userId}`),
    invalidates: () => [
      keys.blocks,
      keys.people,
      keys.profiles,
      keys.feed,
      keys.reads,
      keys.lists,
      keys.allAnnotations,
      // A block either way ends the two readers' conversation (messages.ts).
      keys.messages,
    ],
  });
}

export const REPORT_REASONS: { value: W.ReportReason; label: string }[] = [
  { value: "spam", label: "Spam" },
  { value: "harassment", label: "Harassment" },
  { value: "hate", label: "Hate" },
  { value: "sexual", label: "Sexual content" },
  { value: "child_safety", label: "A child is at risk" },
  { value: "other", label: "Something else" },
];

export const reportReason = (reason: string) =>
  REPORT_REASONS.find((r) => r.value === reason)?.label ?? reason;

/** What was reported, in a word or two. */
export const REPORTED: Record<string, string> = {
  club_post: "A post",
  club_thread: "A thread",
  annotation: "A note",
  profile: "A profile",
  book_review: "A book review",
  reader_list: "A list",
  ai_answer: "An AI answer",
  read: "A read",
  message: "A message",
  video_call: "A video call",
} satisfies Record<W.ReportTarget, string>;

export function useReport() {
  const api = useApi();
  return useWrite<{
    targetType: W.ReportTarget;
    targetId: string;
    reason: W.ReportReason;
    note?: string;
  }>({ write: (input) => api.post("/reports", { ...input }) });
}

export function useReaction() {
  const api = useApi();
  return useWrite<{ targetType: W.ReactionTarget; targetId: string; on: boolean }>({
    write: ({ on, ...target }) => sendReaction(api, on, target),
    optimistic: ({ targetType, targetId, on }) =>
      targetType === "reading_list"
        ? [
            patch<W.ListPage>(keys.list(targetId), (l) =>
              l.liked === on
                ? l
                : { ...l, liked: on, likeCount: Math.max(0, l.likeCount + (on ? 1 : -1)) },
            ),
          ]
        : [],
    invalidates: ({ targetType, targetId }) =>
      targetType === "reading_list" ? [keys.list(targetId)] : [],
  });
}

export interface ListInput {
  title: string;
  description: string | null;
  isPublic: boolean;
}

export function useCreateList() {
  const api = useApi();
  return useWrite<ListInput, { list: { id: string } }>({
    write: (input) => api.post("/lists", { ...input }),
    invalidates: () => [keys.myLists, keys.profiles, keys.feed],
  });
}

export function useUpdateList() {
  const api = useApi();
  return useWrite<ListInput & { id: string }>({
    write: ({ id, ...input }) => api.patch(path`/lists/${id}`, input),
    optimistic: ({ id, ...input }) => [
      patch<W.ListPage>(keys.list(id), (l) => ({ ...l, list: { ...l.list, ...input } })),
    ],
    invalidates: ({ id }) => [keys.list(id), keys.myLists, keys.profiles],
  });
}

export function useDeleteList() {
  const api = useApi();
  return useWrite<{ id: string }>({
    write: ({ id }) => api.delete(path`/lists/${id}`),
    optimistic: ({ id }) => [
      patch<W.MyList[]>(keys.myLists, (ls) => ls.filter((l) => l.id !== id)),
    ],
    invalidates: ({ id }) => [keys.list(id), keys.myLists, keys.profiles],
  });
}

export function useAddListBook() {
  const api = useApi();
  return useWrite<{ listId: string; bookId: string; note?: string }>({
    write: ({ listId, ...input }) => api.put(path`/lists/${listId}/books`, input),
    invalidates: ({ listId }) => [keys.list(listId), keys.myLists],
  });
}

export function useRemoveListBook() {
  const api = useApi();
  return useWrite<{ listId: string; bookId: string }>({
    write: ({ listId, bookId }) => api.delete(path`/lists/${listId}/books/${bookId}`),
    optimistic: ({ listId, bookId }) => [
      patch<W.ListPage>(keys.list(listId), (l) => ({
        ...l,
        books: l.books.filter((b) => b.bookId !== bookId),
      })),
    ],
    invalidates: ({ listId }) => [keys.list(listId), keys.myLists],
  });
}

interface DiaryInput {
  bookId: string;
  ratingHalf?: number | null;
  review?: string | null;
  containsSpoilers?: boolean;
  visibility?: W.Visibility;
  logDate?: number;
}

const DIARY_TOUCHES = [keys.diary, keys.profiles, keys.feed, keys.goals, keys.streak];

export function useCreateDiaryEntry() {
  const api = useApi();
  return useWrite<DiaryInput, { entry: { id: string } }>({
    write: (input) => api.post("/diary", { ...input }),
    invalidates: ({ bookId }) => [...DIARY_TOUCHES, keys.myBook(bookId)],
  });
}

export function useUpdateDiaryEntry() {
  const api = useApi();
  return useWrite<Partial<DiaryInput> & { id: string }>({
    write: ({ id, bookId: _bookId, ...input }) => api.patch(path`/diary/${id}`, input),
    optimistic: ({ id, bookId: _bookId, logDate: _logDate, ...input }) => [
      patch<W.DiaryEntry[]>(keys.diary, (d) =>
        d.map((e) => (e.id === id ? { ...e, ...input } : e)),
      ),
    ],
    invalidates: () => DIARY_TOUCHES,
  });
}

export function useDeleteDiaryEntry() {
  const api = useApi();
  return useWrite<{ id: string }>({
    write: ({ id }) => api.delete(path`/diary/${id}`),
    optimistic: ({ id }) => [
      patch<W.DiaryEntry[]>(keys.diary, (d) => d.filter((e) => e.id !== id)),
    ],
    invalidates: () => DIARY_TOUCHES,
  });
}

/** Who sees a review, a note, or a list, as every screen says it. */
export const VISIBILITY_LABELS: Record<W.Visibility, string> = {
  private: "Private",
  friends: "Close friends",
  public: "Public",
};
