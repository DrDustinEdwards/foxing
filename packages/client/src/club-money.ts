// A club's money beyond a seat: a meeting's ticket or shared cost, a seat given to someone else, a donation, and the member the
// leader lets see the earnings. Each payment opens a Stripe checkout; the screen sends the buyer to its `url`.
import type * as W from "@foxing/types";
import { useQuery } from "@tanstack/react-query";
import { path } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useWrite } from "./query";

const paid = () => [keys.orders, keys.reads];

/** Whoever may call the meeting off sets a ticket price, or a cost to share and what it was for; nulls clear it. */
export function useSetMeetingMoney(meetingId: string) {
  const api = useApi();
  return useWrite<W.MeetingMoneyInput, { meeting: W.ReadMeeting }>({
    write: (input) => api.put(path`/meetings/${meetingId}/money`, { ...input }),
    invalidates: () => [keys.reads],
  });
}

/** Buys the meeting's ticket, or pays the viewer's share of its cost. */
export function useMeetingCheckout(meetingId: string) {
  const api = useApi();
  return useWrite<void, W.CheckoutResult>({
    write: () => api.post(path`/meetings/${meetingId}/checkout`),
    invalidates: paid,
  });
}

/** Pays for one seat in a read, or one month or year of a club's dues, for someone else. */
export function useGiftCheckout(readId: string) {
  const api = useApi();
  return useWrite<void, W.CheckoutResult>({
    write: () => api.post(path`/reads/${readId}/gift`),
    invalidates: paid,
  });
}

/** The seats the viewer has paid for as gifts here, each with its link's code until someone claims it. */
export function useGifts(readId: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: [...keys.orders, "gifts", readId],
    queryFn: () => api.get<{ gifts: W.Gift[] }>(path`/reads/${readId}/gifts`).then((r) => r.gifts),
    enabled,
  });
}

export function useClaimGift() {
  const api = useApi();
  return useWrite<{ code: string } & W.JoinReadInput, { readId: string }>({
    write: ({ code, ...input }) => api.post(path`/gifts/${code}/claim`, input),
    invalidates: paid,
  });
}

/** A member gives the club an amount they choose. */
export function useGive(readId: string) {
  const api = useApi();
  return useWrite<{ amountCents: number }, W.CheckoutResult>({
    write: (input) => api.post(path`/reads/${readId}/give`, input),
    invalidates: paid,
  });
}

/** The leader lets a member see the earnings screen, or stops it. */
export function useSetSeesMoney(readId: string) {
  const api = useApi();
  return useWrite<{ userId: string; seesMoney: boolean }, { ok: true }>({
    write: ({ userId, seesMoney }) =>
      api.put(path`/reads/${readId}/members/${userId}/sees-money`, { seesMoney }),
    invalidates: () => [keys.reads],
  });
}
