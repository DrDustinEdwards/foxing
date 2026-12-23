// Writers' pages (writers.ts in @foxing/types). Its own entry, not part of the barrel, so only the pages that show a writer load it. Joining,
// paying, leaving and the shared emails are the read hooks with the page's id.
import type * as W from "@foxing/types";
import { useSeededQuery } from "capsomer/react/data";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useWrite } from "./query";

const enc = encodeURIComponent;

export function useWriterPage<S extends W.WriterPage | undefined = undefined>(
  username: string,
  seed?: S,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.writer(username),
      queryFn: () => api.get<W.WriterPage>(`/writers/${enc(username)}`),
    },
    seed,
  );
}

export function useWritersIndex<S extends W.WritersIndex | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useSeededQuery(
    { queryKey: keys.writersIndex, queryFn: () => api.get<W.WritersIndex>("/writers") },
    seed,
  );
}

export function useMyWriterPage<S extends W.MyWriterPage | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useSeededQuery(
    { queryKey: keys.myWriterPage, queryFn: () => api.get<W.MyWriterPage>("/writers/me") },
    seed,
  );
}

export function useSaveWriterPage() {
  const api = useApi();
  return useWrite<W.WriterPageInput, W.MyWriterPage>({
    write: (input) => api.put("/writers/me", { ...input }),
    invalidates: () => [keys.writers],
  });
}

export function useSetRecommendations() {
  const api = useApi();
  return useWrite<string[], W.MyWriterPage>({
    write: (usernames) => api.put("/writers/me/recommendations", { usernames }),
    invalidates: () => [keys.writers],
  });
}

/** `input` null takes the book off the writer's page. */
export function useSetReleasePage() {
  const api = useApi();
  return useWrite<{ id: string; input: W.ReleasePageInput | null }, { release: W.ReleasePage }>({
    write: ({ id, input }) =>
      input ? api.put(`/releases/${id}/page`, { ...input }) : api.delete(`/releases/${id}/page`),
    invalidates: () => [keys.releases, keys.writers],
  });
}

/** Gives a writer the follower's email, or takes it back. */
export function useShareEmail() {
  const api = useApi();
  return useWrite<{ writerId: string; shareEmail: boolean }, { ok: true }>({
    write: ({ writerId, shareEmail }) => api.patch(`/follows/${writerId}`, { shareEmail }),
    invalidates: () => [keys.writers],
  });
}

/** Buys a writer's finished ebook: opens Stripe's checkout, whose page is the answer's `url`. */
export function useBookCheckout(bookId: string) {
  const api = useApi();
  return useWrite<void, W.CheckoutResult>({
    write: () => api.post(`/releases/${bookId}/checkout`),
    invalidates: () => [keys.orders],
  });
}
