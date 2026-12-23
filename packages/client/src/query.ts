// useWrite is Capsomer's mutation (capsomer/react/data) with optimistic patches that roll
// back on failure and a targeted refetch; only the words for a failed write are Foxing's.
import type { QueryKey } from "@tanstack/react-query";
import type { ReactionTarget } from "@foxing/types";
import { useSeededQuery, useWrite as capsomerWrite, type WriteSpec } from "capsomer/react/data";
import { type ApiClient, writeErrorMessage } from "./http";

export function useWrite<V = void, R = unknown>(spec: WriteSpec<V, R>) {
  return capsomerWrite(spec, writeErrorMessage);
}

type Clock<T> = (query: { state: { data?: T; dataUpdateCount: number } }) => number | false;

/** A seeded query asked again on a clock (react-query's `refetchInterval`), which stops while the app is out of view. */
export function useClockedQuery<T, S extends T | undefined>(
  options: { queryKey: QueryKey; queryFn: () => Promise<T> },
  refetchInterval: number | false | Clock<T>,
  seed?: S,
) {
  // Capsomer passes the query's options on whole; its type names only some of them.
  const clocked = { ...options, refetchInterval };
  return useSeededQuery<T, S>(clocked, seed);
}

/**
 * The clock for what the server is still preparing: every few seconds, then every minute for one that takes long. The server marks
 * one that never finishes as failed.
 */
export const whilePreparing =
  <T>(preparing: (data: T) => boolean): Clock<T> =>
  ({ state }) => {
    if (state.data === undefined || !preparing(state.data)) return false;
    return state.dataUpdateCount < 100 ? 3000 : 60_000;
  };

/** The one way a reaction is given or taken back; each hook says what it changes on screen. */
export function sendReaction(
  api: ApiClient,
  on: boolean,
  target: { targetType: ReactionTarget; targetId: string; kind?: string },
) {
  const body = { kind: "like", ...target };
  return on ? api.put("/reactions", body) : api.delete("/reactions", body);
}
