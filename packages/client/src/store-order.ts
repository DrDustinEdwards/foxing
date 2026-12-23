// Its own entry: only the phone app buys through a store.
import type * as W from "@foxing/types";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useWrite } from "./query";

/**
 * The same asks as the website's checkouts (`/reads/:id/checkout`, `/gift` and `/give`, `/meetings/:id/checkout`), from a phone app
 * that pays by its store's billing: the answer names the store product to buy, and no page.
 */
export function useStoreOrder() {
  const api = useApi();
  return useWrite<
    { path: string; store: W.AgeSignalInput["source"]; input?: Record<string, unknown> },
    W.StoreCheckoutResult
  >({
    write: ({ path, store, input }) => api.post(`${path}?store=${store}`, input),
    invalidates: () => [keys.orders],
  });
}
