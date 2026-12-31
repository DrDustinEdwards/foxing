// Paying and being paid: a seat's checkout, the reader's orders, and a leader's payouts. Stripe decides what is paid, so nothing here
// is patched in place; a write refetches what it changed.
import type * as W from "@foxing/types";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { qs, path } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useWrite } from "./query";

export function useConfirmAdult() {
  const api = useApi();
  return useWrite<void, { adultConfirmedAt: number }>({
    write: () => api.post("/me/adult"),
    // Every read, club, writer, and video room that asks for it says so on its page.
    invalidates: () => [keys.me, keys.reads],
  });
}

/** The phone sends what its app store says of the reader's age before a step that needs 18 or older. */
export function useSendAgeSignal() {
  const api = useApi();
  return useWrite<W.AgeSignalInput, { ok: true }>({
    write: (input) => api.post("/me/age-signal", { ...input }),
    invalidates: () => [keys.me],
  });
}

/** The caller sends the buyer to `url`, Stripe's page. */
export function useSeatCheckout(readId: string) {
  const api = useApi();
  return useWrite<W.SeatCheckoutInput, W.CheckoutResult>({
    write: (input) => api.post(path`/reads/${readId}/checkout`, { ...input }),
    invalidates: () => [keys.orders, keys.reads],
  });
}

export function useOrders() {
  const api = useApi();
  return useQuery({
    queryKey: keys.orders,
    queryFn: () => api.get<{ orders: W.Order[] }>("/orders").then((r) => r.orders),
  });
}

/**
 * Polled after Stripe sends the buyer back, until Stripe's event has said whether the order is paid. A phone app's order can still be
 * paid once it has expired, when a parent approves it days later, so it is asked for less often and not given up.
 */
export function useOrder(orderId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: keys.order(orderId ?? ""),
    enabled: orderId !== null,
    queryFn: () => api.get<{ order: W.Order }>(path`/orders/${orderId ?? ""}`).then((r) => r.order),
    refetchInterval: (query) => {
      const order = query.state.data;
      // Stripe's event is usually here within seconds; after a minute of asking, ask less often.
      if (order?.status === "pending") return query.state.dataUpdateCount < 30 ? 2000 : 30_000;
      return order?.status === "expired" && order.provider !== "stripe" && !order.storeOwesRefund
        ? 30_000
        : false;
    },
  });
}

function useOrderWrite(action: "cancel" | "refund") {
  const api = useApi();
  return useWrite<string, { order: W.Order }>({
    write: (orderId) => api.post(path`/orders/${orderId}/${action}`),
    invalidates: () => [keys.orders, keys.reads, keys.writers, keys.earnings],
  });
}

export const useCancelOrder = () => useOrderWrite("cancel");
export const useRefundOrder = () => useOrderWrite("refund");

export function useLeaderAccount() {
  const api = useApi();
  return useQuery({
    queryKey: keys.leader,
    queryFn: () => api.get<{ account: W.LeaderAccount }>("/me/leader").then((r) => r.account),
  });
}

function useLeaderLink(to: "onboarding" | "dashboard") {
  const api = useApi();
  return useWrite<void, { url: string }>({
    write: () => api.post(path`/me/leader/${to}`),
    invalidates: () => [keys.leader],
  });
}

export const useLeaderOnboarding = () => useLeaderLink("onboarding");
export const useLeaderDashboard = () => useLeaderLink("dashboard");

export function useLeaderPayouts() {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: [...keys.leader, "payouts"],
    queryFn: ({ pageParam }) =>
      api.get<W.LeaderPayouts>(`/me/leader/payouts${qs({ cursor: pageParam })}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useReadEarnings(readId: string) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: [...keys.earnings, readId],
    queryFn: ({ pageParam }) =>
      api.get<W.ReadEarnings>(path`/reads/${readId}/earnings` + qs({ cursor: pageParam })),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** Merch: opens Stripe's checkout for one item of the shop. No account needed. */
export function useShopCheckout() {
  const api = useApi();
  return useWrite<{ productId: number; variantId: number; quantity: number }, { url: string }>({
    write: (input) => api.post("/shop/checkout", input),
  });
}
