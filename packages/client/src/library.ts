// Reads take an optional seed (the web loader's data); writes patch the cache first and refetch only what they touched.
import { SHELF_LABELS } from "@foxing/types";
import type * as W from "@foxing/types";
import { type InfiniteData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ApiError, qs, path } from "./http";
import { keys } from "./keys";
import { useApi, useStatusWriter } from "./provider";
import { patch, patchAll, useSeededQuery } from "capsomer/react/data";
import { useWrite, whilePreparing } from "./query";

/** One status of the reader's library, a page at a time; `first` is the page the server already sent, latest first. */
export function useLibrary(
  status: W.ShelfStatus,
  {
    sort = "updated",
    first,
    enabled,
  }: { sort?: W.LibrarySort; first?: W.LibraryPage; enabled?: boolean } = {},
) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: [...keys.libraryShelf(status), sort],
    queryFn: ({ pageParam }) =>
      api.get<W.LibraryPage>(`/library${qs({ status, sort, cursor: pageParam })}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
    // An upload is unpacked after its answer: look again until it is ready or has failed.
    refetchInterval: whilePreparing((all: InfiniteData<W.LibraryPage>) =>
      all.pages.some((p) => p.books.some((e) => e.fileStatus === "preparing")),
    ),
    ...(first && { initialData: { pages: [first], pageParams: [null] } }),
  });
}

/** The status of every book in the library, by book, for the screens that only mark which books are in it. */
export function useBookStatuses() {
  const api = useApi();
  return useQuery({
    queryKey: keys.libraryStatuses,
    queryFn: () => api.get<Record<string, W.ShelfStatus>>("/library/statuses"),
  });
}

/** Changes the books of every loaded page of one status. */
export const patchShelf = (
  status: W.ShelfStatus,
  update: (books: W.LibraryEntry[], page: number) => W.LibraryEntry[],
) =>
  patchAll<InfiniteData<W.LibraryPage>>(keys.libraryShelf(status), (all) => ({
    ...all,
    pages: all.pages.map((p, i) => ({ ...p, books: update(p.books, i) })),
  }));

export function useMyBook<S extends W.MyBookState | undefined = undefined>(
  bookId: string,
  seed?: S,
  enabled = true,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.myBook(bookId),
      queryFn: () => api.get<W.MyBookState>(path`/library/${bookId}`),
      enabled,
    },
    seed,
  );
}

interface SetStatusVars {
  bookId: string;
  status: W.ShelfStatus | null;
  book?: W.BookRef &
    Partial<Pick<W.LibraryEntry, "readable" | "progressPct" | "fileStatus" | "fileProblem">>;
}

const SHELVES = Object.keys(SHELF_LABELS) as W.ShelfStatus[];

/** What became of an own copy, said to the reader; null when it was shelved. One sent to a club may be on the reader's shelf already. */
export const ownCopyProblem = (r: W.ImportShelfResult, toClub = false) =>
  r.already && !toClub
    ? "That book is already on your shelf. You can change its status there."
    : r.skipped
      ? "That title or author is not allowed."
      : r.full
        ? "Your shelf of books Foxing does not carry is full."
        : null;

interface OwnCopy {
  title: string;
  author: string;
  /** 10 or 13 characters; the server checks it. */
  isbn?: string;
  status: W.ShelfStatus;
  /** A club the reader is in: a book they want to read goes on its want list too. */
  clubId?: string;
}

/**
 * Shelves a book the reader has somewhere else (a Kindle, a library app, paper) or found in a store: Foxing's own book where it
 * has one, else the title and author alone. The same road a Goodreads file takes, for one book.
 */
export function useKeepOwnCopy(onKept?: () => void) {
  const api = useApi();
  return useWrite<OwnCopy, W.ImportShelfResult>({
    write: async ({ clubId, ...row }) => {
      // A club that is not named is left out of what is sent.
      const result = await api.post<W.ImportShelfResult>("/library/import", {
        rows: [row],
        clubId,
      });
      const problem = ownCopyProblem(result, !!clubId);
      if (problem) throw new ApiError(422, "not_kept", problem);
      return result;
    },
    invalidates: ({ clubId }) => [keys.library, ...(clubId ? [keys.clubShelf(clubId)] : [])],
    onSuccess: onKept,
  });
}

/** Books Foxing does not carry, from Open Library, for a search already made. */
export function useElsewhere(q: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.elsewhere(q),
    queryFn: ({ signal }) =>
      api
        .get<{ books: W.ElsewhereBook[] }>(`/search/elsewhere${qs({ q })}`, signal)
        .then((r) => r.books),
    enabled: q !== "",
    staleTime: 300_000,
  });
}

/** Shelves one of those books by its Open Library work; `onShelved` gets the work and the address of its page on Foxing. */
export function useShelveElsewhere(onShelved: (key: string, slug: string) => void) {
  const api = useApi();
  return useWrite<{ key: string; status: W.ShelfStatus; isbn13?: string }, { slug: string }>({
    write: (book) => api.post<{ slug: string }>("/library/elsewhere", book),
    invalidates: () => [keys.library],
    onSuccess: ({ slug }, { key }) => onShelved(key, slug),
  });
}

export function useSetBookStatus() {
  const api = useApi();
  const queued = useStatusWriter();
  return useWrite<SetStatusVars>({
    write: ({ bookId, status }) =>
      // Something comes back on success, so `run`'s undefined means only that the write failed.
      queued
        ? queued({ bookId, status }).then(() => true)
        : status === null
          ? api.delete(path`/library/${bookId}`)
          : api.put(path`/library/${bookId}`, { status }),
    optimistic: ({ bookId, status, book }) => [
      ...SHELVES.map((shelf) =>
        patchShelf(shelf, (books, page) => {
          const others = books.filter((e) => e.bookId !== bookId);
          if (shelf !== status || page > 0 || !book) return others;
          return [
            {
              bookId,
              status,
              progressPct: book.progressPct ?? 0,
              title: book.title,
              author: book.author,
              slug: book.slug,
              coverUrl: book.coverUrl,
              updatedAt: Date.now(),
              finishedAt: status === "finished" ? Date.now() : null,
              readable: book.readable ?? false,
              fileStatus: book.fileStatus ?? null,
              fileProblem: book.fileProblem ?? null,
            },
            ...others,
          ];
        }),
      ),
      patch<Record<string, W.ShelfStatus>>(keys.libraryStatuses, (all) =>
        status === null
          ? Object.fromEntries(Object.entries(all).filter(([id]) => id !== bookId))
          : { ...all, [bookId]: status },
      ),
      patch<W.MyBookState>(keys.myBook(bookId), (s) => ({ ...s, status })),
    ],
    // A finish moves goal progress, the statistics, and the streak's finished count.
    invalidates: ({ bookId }) => [
      keys.library,
      keys.myBook(bookId),
      keys.goals,
      keys.streak,
      keys.stats,
    ],
  });
}

/**
 * Says by hand where the reader is in a book Foxing holds no text for, and what their copy is. The last page finishes the book, so
 * the library (this book's state with it), goals, streak, and statistics are read again.
 */
export function useLogProgress() {
  const api = useApi();
  return useWrite<{ bookId: string } & W.LogProgressInput, W.MyBookState>({
    write: ({ bookId, ...input }) => api.put(path`/library/${bookId}/progress`, input),
    invalidates: () => [keys.library, keys.today, keys.goals, keys.streak, keys.stats],
  });
}

export function useShelves<S extends W.Shelf[] | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.shelves,
      queryFn: () => api.get<{ shelves: W.Shelf[] }>("/shelves").then((r) => r.shelves),
    },
    seed,
  );
}

export function useShelf<S extends W.ShelfDetail | undefined = undefined>(id: string, seed?: S) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.shelf(id),
      queryFn: () => api.get<W.ShelfDetail>(path`/shelves/${id}`),
      // No shelf is open: there is nothing to ask for.
      enabled: id !== "",
    },
    seed,
  );
}

export function useCreateShelf() {
  const api = useApi();
  return useWrite<{ name: string; description?: string; isPublic?: boolean }, { shelf: W.Shelf }>({
    write: (input) => api.post<{ shelf: W.Shelf }>("/shelves", input),
    invalidates: () => [keys.shelves],
  });
}

export function useDeleteShelf() {
  const api = useApi();
  return useWrite<{ id: string }>({
    write: ({ id }) => api.delete(path`/shelves/${id}`),
    optimistic: ({ id }) => [patch<W.Shelf[]>(keys.shelves, (s) => s.filter((x) => x.id !== id))],
    invalidates: ({ id }) => [keys.shelves, keys.shelf(id)],
  });
}

export function useToggleShelfBook() {
  const api = useApi();
  return useWrite<{ shelfId: string; bookId: string; on: boolean }>({
    write: ({ shelfId, bookId, on }) =>
      on
        ? api.post(path`/shelves/${shelfId}/books`, { bookId })
        : api.delete(path`/shelves/${shelfId}/books/${bookId}`),
    optimistic: ({ shelfId, bookId, on }) => [
      patch<W.MyBookState>(keys.myBook(bookId), (s) => ({
        ...s,
        shelfIds: on
          ? [...new Set([...s.shelfIds, shelfId])]
          : s.shelfIds.filter((x) => x !== shelfId),
      })),
      patch<W.ShelfDetail>(keys.shelf(shelfId), (d) =>
        on ? d : { ...d, books: d.books.filter((b) => b.id !== bookId) },
      ),
    ],
    invalidates: ({ shelfId, bookId }) => [keys.shelf(shelfId), keys.myBook(bookId)],
  });
}

export function useGoals<S extends W.GoalWithProgress[] | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.goals,
      queryFn: () => api.get<{ goals: W.GoalWithProgress[] }>("/goals").then((r) => r.goals),
    },
    seed,
  );
}

type NewGoal = Omit<W.Goal, "id" | "month" | "week"> & { month?: number; week?: number };

export function useCreateGoal() {
  const api = useApi();
  return useWrite<NewGoal>({
    write: (input) => api.post("/goals", input),
    invalidates: () => [keys.goals],
  });
}

export function useUpdateGoal() {
  const api = useApi();
  return useWrite<{ id: string; target: number }>({
    write: ({ id, target }) => api.patch(path`/goals/${id}`, { target }),
    optimistic: ({ id, target }) => [
      patch<W.GoalWithProgress[]>(keys.goals, (g) =>
        g.map((row) => (row.goal.id === id ? { ...row, goal: { ...row.goal, target } } : row)),
      ),
    ],
    invalidates: () => [keys.goals],
  });
}

export function useDeleteGoal() {
  const api = useApi();
  return useWrite<{ id: string }>({
    write: ({ id }) => api.delete(path`/goals/${id}`),
    optimistic: ({ id }) => [
      patch<W.GoalWithProgress[]>(keys.goals, (g) => g.filter((row) => row.goal.id !== id)),
    ],
    invalidates: () => [keys.goals],
  });
}

export function useStreak<S extends W.Streak | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.streak,
      queryFn: () => api.get<{ streak: W.Streak }>("/streaks/me").then((r) => r.streak),
    },
    seed,
  );
}

export function useStats<S extends W.ReadingStats | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useSeededQuery(
    { queryKey: keys.stats, queryFn: () => api.get<W.ReadingStats>("/stats") },
    seed,
  );
}

/** The reader's own notes across every book, newest first, a page at a time: `fetchNextPage` asks for the next 50. */
export function useMyAnnotations(types: W.NoteType[]) {
  const api = useApi();
  const list = types.join(",");
  return useInfiniteQuery({
    queryKey: keys.myAnnotations(list),
    queryFn: ({ pageParam }) =>
      api.get<W.MyNotesPage>(`/annotations${qs({ types: list, cursor: pageParam })}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useVocabulary<S extends W.VocabularyWord[] | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.vocabulary,
      queryFn: () => api.get<{ words: W.VocabularyWord[] }>("/vocabulary").then((r) => r.words),
    },
    seed,
  );
}

export function useSetMastered() {
  const api = useApi();
  return useWrite<{ id: string; mastered: boolean }>({
    write: ({ id, mastered }) => api.patch(path`/vocabulary/${id}`, { mastered }),
    optimistic: ({ id, mastered }) => [
      patch<W.VocabularyWord[]>(keys.vocabulary, (words) =>
        words.map((w) => (w.id === id ? { ...w, mastered } : w)),
      ),
    ],
    invalidates: () => [keys.vocabulary],
  });
}

export function useDeleteWord() {
  const api = useApi();
  return useWrite<{ id: string }>({
    write: ({ id }) => api.delete(path`/vocabulary/${id}`),
    optimistic: ({ id }) => [
      patch<W.VocabularyWord[]>(keys.vocabulary, (words) => words.filter((w) => w.id !== id)),
    ],
    invalidates: () => [keys.vocabulary],
  });
}

export function useNotifications() {
  const api = useApi();
  return useQuery({
    queryKey: keys.notifications,
    queryFn: () => api.get<W.NotificationsPage>("/notifications"),
  });
}

/** Every notification, newest first, a page at a time; `first` is the page the server already sent. */
export function useNotificationPages(first?: W.NotificationsPage) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: keys.notificationPages,
    queryFn: ({ pageParam }) =>
      api.get<W.NotificationsPage>(`/notifications${qs({ cursor: pageParam })}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    ...(first && { initialData: { pages: [first], pageParams: [null] } }),
  });
}

export function useMarkNotificationsRead() {
  const api = useApi();
  return useWrite<{ ids?: string[] } | void>({
    write: (vars) => api.post("/notifications/read", vars?.ids ? { ids: vars.ids } : { all: true }),
    optimistic: (vars) => {
      const now = (n: W.NotificationItem) => !n.isRead && (!vars?.ids || vars.ids.includes(n.id));
      const read = (page: W.NotificationsPage): W.NotificationsPage => ({
        ...page,
        notifications: page.notifications.map((n) => (now(n) ? { ...n, isRead: true } : n)),
        // The count is of every notification, not of this page's.
        unread: vars?.ids ? page.unread - page.notifications.filter(now).length : 0,
      });
      return [
        patch<W.NotificationsPage>(keys.notifications, read),
        patch<InfiniteData<W.NotificationsPage>>(keys.notificationPages, (all) => ({
          ...all,
          pages: all.pages.map(read),
        })),
      ];
    },
    invalidates: () => [keys.notifications],
  });
}
