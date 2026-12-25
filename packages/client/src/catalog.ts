// Catalog hooks. All but recommendations are the same for every reader.
import type * as W from "@foxing/types";
import { useDebounced } from "capsomer/react/form-hooks";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { qs, path } from "./http";
import { type CatalogQuery, keys } from "./keys";
import { useApi } from "./provider";
import { useSeededQuery } from "capsomer/react/data";
import { useWrite } from "./query";

export function useDiscover() {
  const api = useApi();
  return useQuery({ queryKey: keys.discover, queryFn: () => api.get<W.DiscoverPage>("/discover") });
}

export function useBrowse(query: CatalogQuery) {
  const api = useApi();
  return useQuery({
    queryKey: keys.browse(query),
    queryFn: () => api.get<W.BrowsePage>(`/books${qs({ ...query })}`),
    placeholderData: keepPreviousData,
  });
}

/** Search as the reader types: it waits for a pause, asks for nothing under two characters, and keeps the last answer up while the next loads. */
export function useSearch(q: string) {
  const api = useApi();
  const typed = q.trim();
  const term = useDebounced(typed, 250);
  const { data, error, isError, isFetching, refetch } = useQuery({
    queryKey: keys.search(term),
    queryFn: ({ signal }) => api.get<W.SearchPage>(`/search${qs({ q: term })}`, signal),
    enabled: term !== "",
    placeholderData: keepPreviousData,
  });
  return {
    data: typed ? data : undefined,
    error,
    isError,
    refetch,
    /** The answer to what is typed now is still to come. */
    isFetching: typed !== term || isFetching,
  };
}

export function useBookPage<S extends W.BookPage | undefined = undefined>(
  idOrSlug: string,
  seed?: S,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.book(idOrSlug),
      queryFn: () => api.get<W.BookPage>(path`/books/${idOrSlug}`),
    },
    seed,
  );
}

export function useAuthor<S extends W.AuthorPage | undefined = undefined>(slug: string, seed?: S) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.author(slug),
      queryFn: () => api.get<W.AuthorPage>(path`/authors/${slug}`),
    },
    seed,
  );
}

export function useRecommendations<S extends W.Recommendations | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.recommendations,
      queryFn: () => api.get<W.Recommendations>("/recommendations"),
    },
    seed,
  );
}

/** Asks the AI for fresh picks. `agree` first records the reader's one-time yes to AI help, the step shown when `consentRequired`. */
export function useRefreshRecommendations() {
  const api = useApi();
  return useWrite<{ agree: true } | void, W.Recommendations>({
    write: async (vars) => {
      if (vars?.agree) await api.post("/companion/consent");
      return api.post<W.Recommendations>("/recommendations");
    },
    invalidates: () => [keys.recommendations],
  });
}

export function useBotm() {
  const api = useApi();
  return useQuery({ queryKey: keys.botm, queryFn: () => api.get<W.BotmEntry[]>("/botm") });
}

export function usePickClubs() {
  const api = useApi();
  return useQuery({ queryKey: keys.picks, queryFn: () => api.get<W.PickClubSummary[]>("/picks") });
}

export function usePickClub(slug: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.pickClub(slug),
    queryFn: () => api.get<W.PickClubPage>(path`/picks/${slug}`),
  });
}

export function useAwards() {
  const api = useApi();
  return useQuery({ queryKey: keys.awards, queryFn: () => api.get<W.AwardSummary[]>("/awards") });
}

export function useAward(slug: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.award(slug),
    queryFn: () => api.get<W.AwardDetail>(path`/awards/${slug}`),
  });
}

/** Foxing's notices to every reader. The web page draws them from its loader. */
export function useAnnouncements() {
  const api = useApi();
  return useQuery({
    queryKey: keys.announcements,
    queryFn: () => api.get<W.Announcement[]>("/announcements"),
  });
}

export function useJournal() {
  const api = useApi();
  return useQuery({ queryKey: keys.journal, queryFn: () => api.get<W.JournalCard[]>("/journal") });
}

export function useJournalPost(slug: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.journalPost(slug),
    queryFn: () => api.get<W.JournalPost>(path`/journal/${slug}`),
  });
}
