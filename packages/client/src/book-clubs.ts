// Book clubs (book-clubs.ts in @foxing/types) and a book's forum. Its own entry, not part of the barrel, so the pages that never show a club do not load
// it. A club's seats, talk, polls and people are the read hooks with the club's id: useJoinRead, useLeaveRead, useReadPeople,
// useCreateThread and the rest.
import type * as W from "@foxing/types";
import type { QueryKey } from "@tanstack/react-query";
import { useSeededQuery } from "capsomer/react/data";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useWrite } from "./query";

const enc = encodeURIComponent;
const reads = (): QueryKey[] => [keys.reads, keys.accountClubs];

/** The Book clubs page: the reader's own clubs, then public ones they are not in. */
export function useBookClubsIndex<S extends W.BookClubsIndex | undefined = undefined>(
  seed?: S,
  enabled = true,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.bookClubsIndex,
      enabled,
      queryFn: async (): Promise<W.BookClubsIndex> => {
        const [mine, listed] = await Promise.all([
          api.get<{ clubs: W.MyBookClubCard[] }>("/clubs/mine"),
          api.get<{ clubs: W.BookClubCard[] }>("/clubs"),
        ]);
        const mineIds = new Set(mine.clubs.map((c) => c.id));
        return { mine: mine.clubs, discover: listed.clubs.filter((c) => !mineIds.has(c.id)) };
      },
    },
    seed,
  );
}

/**
 * A book's open talk page: its general threads and each chapter's talk, open once the reader has got that far. Its threads and posts
 * are the read hooks with `forum.id` (useCreateThread, useReadThreads, useThreadPage, useCreatePost); a chapter's thread is
 * GET /books/:id/forum/chapters/:chapterId.
 */
export function useBookForum<S extends W.BookForumPage | undefined = undefined>(
  bookIdOrSlug: string,
  seed?: S,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.bookForum(bookIdOrSlug),
      queryFn: () => api.get<W.BookForumPage>(`/books/${enc(bookIdOrSlug)}/forum`),
    },
    seed,
  );
}

/** A chapter's thread on the book's forum, made on first need. Refused with `chapter_closed` until the reader has got that far. */
export function useForumChapter(bookIdOrSlug: string, chapterId: string, enabled = true) {
  const api = useApi();
  return useSeededQuery({
    queryKey: [...keys.bookForum(bookIdOrSlug), chapterId],
    enabled,
    queryFn: () =>
      api.get<W.ReadThreadPage>(`/books/${enc(bookIdOrSlug)}/forum/chapters/${enc(chapterId)}`),
  });
}

/** `code` opens a link-only club to a person who is not in it yet. */
export function useBookClubPage<S extends W.BookClubPage | undefined = undefined>(
  idOrSlug: string,
  seed?: S,
  code?: string,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.bookClubPage(idOrSlug, code),
      queryFn: () =>
        api.get<W.BookClubPage>(`/clubs/${enc(idOrSlug)}${code ? `?code=${enc(code)}` : ""}`),
    },
    seed,
  );
}

export function useCreateBookClub() {
  const api = useApi();
  return useWrite<W.CreateBookClubInput, { club: W.BookClubCard }>({
    write: (input) => api.post("/clubs", { ...input }),
    invalidates: reads,
  });
}

export function useUpdateBookClub() {
  const api = useApi();
  return useWrite<{ clubId: string } & W.UpdateBookClubInput, { club: W.BookClubCard }>({
    write: ({ clubId, ...fields }) => api.patch(`/clubs/${clubId}`, fields),
    invalidates: reads,
  });
}

/** The leader closes a club that is between books; what it read stays, each read on its own. */
export function useDeleteBookClub() {
  const api = useApi();
  return useWrite<{ clubId: string }, { ok: true }>({
    write: ({ clubId }) => api.delete(`/clubs/${clubId}`),
    invalidates: reads,
  });
}

/** "Pick our next book": a read inside the club with a seat for every member. Published at once when it is self-paced. */
export function useStartClubRead() {
  const api = useApi();
  return useWrite<{ clubId: string } & W.StartClubReadInput, { read: W.ReadInfo }>({
    write: ({ clubId, ...input }) => api.post(`/clubs/${clubId}/reads`, input),
    invalidates: reads,
  });
}

/** The club's shelf, for a member: its want list, suggestions, record, goal and what is coming up. */
export function useClubShelf(clubId: string) {
  const api = useApi();
  return useSeededQuery({
    queryKey: keys.clubShelf(clubId),
    queryFn: () => api.get<W.ClubShelf>(`/clubs/${clubId}/shelf`),
  });
}

/** Put a book on the club's want list, with a line on why. */
export function useAddWanted() {
  const api = useApi();
  return useWrite<{ clubId: string } & W.AddWantedInput>({
    write: ({ clubId, ...input }) => api.post(`/clubs/${clubId}/want`, input),
    invalidates: ({ clubId }) => [keys.clubShelf(clubId)],
  });
}

export function useRemoveWanted() {
  const api = useApi();
  return useWrite<{ clubId: string; bookId: string }>({
    write: ({ clubId, bookId }) => api.delete(`/clubs/${clubId}/want/${enc(bookId)}`),
    invalidates: ({ clubId }) => [keys.clubShelf(clubId)],
  });
}
