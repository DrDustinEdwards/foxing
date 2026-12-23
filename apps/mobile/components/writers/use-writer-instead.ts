import { useWriterAt } from "@foxing/client/writers";
import type { Href } from "expo-router";
import { isNotFound } from "@/components/ui/error-state";

type Query = { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };

/**
 * A notification names a writer's page by a read's address, which answers not found for one. `path` is then where it leads: the
 * chapter in the reader, or the writer's page. `query` is the read's own, still pending while that is asked and failed if it cannot be.
 */
export function useWriterInstead<Q extends Query>(query: Q, id: string, chapterId = "") {
  const at = useWriterAt(id, chapterId, query.isError && isNotFound(query.error));
  const path: Href | null = !at.data
    ? null
    : at.data.bookId
      ? `/reader/${at.data.bookId}?chapter=${encodeURIComponent(chapterId)}`
      : `/writers/${at.data.username}`;
  const failed = at.isError && !isNotFound(at.error);
  return {
    path,
    query: {
      ...query,
      isPending: query.isPending || at.isLoading,
      ...(failed ? { error: at.error, refetch: at.refetch } : {}),
    },
  };
}
