// Book clubs (book-clubs.ts in @foxing/types). Its own entry, not part of the barrel, so the pages that never show a club do not load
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
