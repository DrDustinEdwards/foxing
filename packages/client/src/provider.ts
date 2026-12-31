import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { createQueryClient } from "capsomer/react/data";
import { createContext, createElement, type ReactNode, useContext } from "react";
import type { ShelfStatus } from "@foxing/types";
import { ApiError, type ApiClient } from "./http";

const ApiContext = createContext<ApiClient | null>(null);

/** How a shelf change is written. The web sends it at once; the app queues it so it survives being offline. */
export type StatusWriter = (vars: {
  bookId: string;
  status: ShelfStatus | null;
}) => Promise<unknown>;
const StatusWriterContext = createContext<StatusWriter | null>(null);

export function useStatusWriter(): StatusWriter | null {
  return useContext(StatusWriterContext);
}

export function useApi(): ApiClient {
  const api = useContext(ApiContext);
  if (!api) throw new Error("useApi needs <FoxingDataProvider> above it.");
  return api;
}

/** Reads stay fresh for 30 seconds (a loader-seeded page does not refetch on mount);
 *  4xx answers are not retried, and writes are never retried (the reader sees the
 *  error and decides). */
export function createFoxingQueryClient(): QueryClient {
  return createQueryClient({
    staleTime: 30_000,
    retries: 2,
    final: (e) => e instanceof ApiError && e.status >= 400 && e.status < 500,
  });
}

export function FoxingDataProvider({
  api,
  queryClient,
  statusWriter = null,
  children,
}: {
  api: ApiClient;
  queryClient: QueryClient;
  statusWriter?: StatusWriter | null;
  children: ReactNode;
}) {
  return createElement(
    QueryClientProvider,
    { client: queryClient },
    createElement(
      ApiContext.Provider,
      { value: api },
      createElement(StatusWriterContext.Provider, { value: statusWriter }, children),
    ),
  );
}
