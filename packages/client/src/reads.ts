// Reads and seats (CONTRACT.md in @foxing/types). A write refetches the reads it changed; the read's page is the one place a seat's
// view of it lives, so every seat and schedule write invalidates it.
import type * as W from "@foxing/types";
import { type QueryKey, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useSeededQuery } from "capsomer/react/data";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useWrite } from "./query";

const enc = encodeURIComponent;

function search(params: object): string {
  const pairs = Object.entries(params).filter(([, v]) => v !== undefined && v !== false);
  const text = new URLSearchParams(pairs.map(([k, v]) => [k, String(v)])).toString();
  return text ? `?${text}` : "";
}

/** GET /reads: the one search over listed reads, a page at a time. */
export function useReads(query: Omit<W.ReadsQuery, "cursor"> = {}) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: keys.readsList(query),
    queryFn: ({ pageParam }) =>
      api.get<W.ReadsPage>(`/reads${search({ ...query, cursor: pageParam })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** The Reads tab: the reader's own reads, then listed ones they are not in. */
export function useReadsIndex<S extends W.ReadsIndex | undefined = undefined>(
  seed?: S,
  enabled = true,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.readsIndex,
      enabled,
      queryFn: async (): Promise<W.ReadsIndex> => {
        const [mine, discover] = await Promise.all([
          api.get<{ reads: W.MyReadCard[] }>("/reads/mine"),
          api.get<W.ReadsPage>("/reads"),
        ]);
        const mineIds = new Set(mine.reads.map((r) => r.id));
        return {
          mine: mine.reads,
          discover: { ...discover, reads: discover.reads.filter((r) => !mineIds.has(r.id)) },
        };
      },
    },
    seed,
  );
}

/** `code` opens a link-only read to a person who has no seat in it yet. */
export function useReadPage<S extends W.ReadPage | undefined = undefined>(
  idOrSlug: string,
  seed?: S,
  code?: string,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.readPage(idOrSlug, code),
      queryFn: () => api.get<W.ReadPage>(`/reads/${enc(idOrSlug)}${search({ code })}`),
    },
    seed,
  );
}

type OfRead = { readId: string };
type OfSeat = { readId: string; userId: string };
const all = (): QueryKey[] => [keys.reads];
const pages = (): QueryKey[] => [keys.readPages];
/** A read is a row of the account page's hand-over list too, so making, publishing or deleting one rereads it. */
const readsAndHandover = (): QueryKey[] => [keys.reads, keys.accountClubs];

export function useCreateRead() {
  const api = useApi();
  return useWrite<W.CreateReadInput, { read: W.ReadInfo }>({
    write: (input) => api.post("/reads", { ...input }),
    invalidates: readsAndHandover,
  });
}

export function useUpdateRead() {
  const api = useApi();
  return useWrite<OfRead & W.UpdateReadInput, { read: W.ReadInfo }>({
    write: ({ readId, ...fields }) => api.patch(`/reads/${readId}`, fields),
    invalidates: all,
  });
}

/** A draft only. */
export function useDeleteRead() {
  const api = useApi();
  return useWrite<OfRead, { ok: true }>({
    write: ({ readId }) => api.delete(`/reads/${readId}`),
    invalidates: readsAndHandover,
  });
}

function useReadMove<R>(move: string, invalidates = all) {
  const api = useApi();
  return useWrite<OfRead, R>({
    write: ({ readId }) => api.post(`/reads/${readId}/${move}`),
    invalidates,
  });
}

export const usePublishRead = () => useReadMove<{ read: W.ReadInfo }>("publish", readsAndHandover);
export const useFinishRead = () => useReadMove<{ read: W.ReadInfo }>("finish");
export const useCancelRead = () => useReadMove<{ read: W.ReadInfo; refunds: number }>("cancel");
export const useRotateInviteCode = () => useReadMove<{ joinCode: string }>("invite-code");

/** The answer's chapters are the caller's own view of them: the page is read again, never patched from the answer. */
export function usePauseRead() {
  const api = useApi();
  return useWrite<OfRead & W.PauseReadInput, { chapters: W.ReadChapterItem[] }>({
    write: ({ readId, ...input }) => api.post(`/reads/${readId}/pause`, input),
    invalidates: pages,
  });
}

export function useHandOverRead() {
  const api = useApi();
  return useWrite<OfRead & W.HandOverReadInput, { read: W.ReadInfo }>({
    write: ({ readId, ...input }) => api.post(`/reads/${readId}/hand-over`, input),
    invalidates: all,
  });
}

/** "Start the next read with these people": a draft that invites every seat of this one. */
export function useStartNextRead() {
  const api = useApi();
  return useWrite<OfRead & W.NextReadInput, { read: W.ReadInfo }>({
    write: ({ readId, ...input }) => api.post(`/reads/${readId}/next`, input),
    invalidates: all,
  });
}

export function useSetSchedule() {
  const api = useApi();
  return useWrite<OfRead & W.SetScheduleInput, { chapters: W.ReadChapterItem[] }>({
    write: ({ readId, ...input }) => api.put(`/reads/${readId}/schedule`, input),
    invalidates: pages,
  });
}

export function useUpdateReadChapter() {
  const api = useApi();
  return useWrite<
    OfRead & { chapterId: string } & W.UpdateReadChapterInput,
    { chapter: W.ReadChapterItem; intro: string | null }
  >({
    write: ({ readId, chapterId, ...input }) =>
      api.patch(`/reads/${readId}/chapters/${chapterId}`, input),
    invalidates: pages,
  });
}

// Seats and join links

/** Joins, or accepts an invitation. A `pending_payment` seat goes on to checkout. */
export function useJoinRead() {
  const api = useApi();
  return useWrite<OfRead & W.JoinReadInput, W.JoinResult>({
    write: ({ readId, ...input }) => api.post(`/reads/${readId}/join`, input),
    invalidates: all,
  });
}

/** The people leading invite by username; the answer names who was invited and who was passed over. */
export function useInvite() {
  const api = useApi();
  return useWrite<OfRead & { usernames: string[] }, { invited: string[]; skipped: string[] }>({
    write: ({ readId, usernames }) => api.post(`/reads/${readId}/invites`, { usernames }),
    invalidates: all,
  });
}

/** What joining a read or a club asks: rules to agree to, the leader's questions; and, with a seat, the leader's welcome. */
export function useJoinAsks(idOrSlug: string, code?: string) {
  const api = useApi();
  return useQuery({
    queryKey: [...keys.reads, "joining", idOrSlug, code ?? ""],
    queryFn: () =>
      api.get<W.JoinAsks>(`/reads/${enc(idOrSlug)}/joining${code ? `?code=${enc(code)}` : ""}`),
    retry: false,
  });
}

/** The read a join code opens, read before joining. `club` and `memberCount` are the club screens' and go with them. */
export function useInvitePreview(code: string) {
  const api = useApi();
  return useQuery({
    queryKey: [...keys.reads, "invite", code],
    queryFn: () => api.get<W.JoinPreview & W.InvitePreview>(`/join/${enc(code)}`),
    enabled: code.length > 0,
    retry: false,
  });
}

export function useJoinByCode() {
  const api = useApi();
  return useWrite<
    { code: string } & W.JoinReadInput,
    W.JoinResult & { club: { id: string; slug: string | null } }
  >({
    write: ({ code, ...input }) => api.post(`/join/${enc(code)}`, input),
    invalidates: () => [keys.reads],
  });
}

export function useUpdateSeat() {
  const api = useApi();
  return useWrite<OfRead & W.JoinReadInput, { seat: W.MySeat }>({
    write: ({ readId, ...input }) => api.patch(`/reads/${readId}/seats/me`, input),
    invalidates: pages,
  });
}

/** Leaves the read, or declines an invitation to it. */
export function useLeaveRead() {
  const api = useApi();
  return useWrite<OfRead, { ok: true }>({
    write: ({ readId }) => api.delete(`/reads/${readId}/seats/me`),
    invalidates: all,
  });
}

/** The people with a seat; the leaders may ask for another status (`requested`, `banned`, ...). */
export function useReadPeople(readId: string, status?: W.SeatStatus) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: keys.readPeople(readId, status),
    queryFn: ({ pageParam }) =>
      api.get<W.ReadPeoplePage>(`/reads/${readId}/people${search({ status, cursor: pageParam })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

function useSeatMove<V extends OfSeat, R>(move: string) {
  const api = useApi();
  return useWrite<V, R>({
    write: ({ readId, userId, ...input }) =>
      api.post(`/reads/${readId}/seats/${userId}/${move}`, input),
    invalidates: all,
  });
}

type Person = { person: W.ReadPerson };
export const useApproveSeat = () => useSeatMove<OfSeat, Person>("approve");
export const useDeclineSeat = () => useSeatMove<OfSeat, { ok: true }>("decline");
export const useBanSeat = () => useSeatMove<OfSeat & W.BanSeatInput, Person>("ban");
export const useUnbanSeat = () => useSeatMove<OfSeat, Person>("unban");
export const useMuteSeat = () => useSeatMove<OfSeat & W.MuteSeatInput, Person>("mute");
export const useSetSeatRole = () => useSeatMove<OfSeat & W.SetSeatRoleInput, Person>("role");

/** The leaders' queue: open reports on what readers wrote in the read. Who reported is never sent. */
export function useReadReports(readId: string, enabled = true) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: keys.readReports(readId),
    queryFn: ({ pageParam }) =>
      api.get<W.ReadReportsPage>(`/reads/${readId}/reports${search({ cursor: pageParam })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });
}

/** `remove` takes the reported post, thread or note down; `dismiss` lets it stand. Either answers every report of it. */
export function useCloseReadReport() {
  const api = useApi();
  return useWrite<OfRead & { reportId: string } & W.CloseReadReportInput, { ok: true }>({
    write: ({ readId, reportId, ...input }) =>
      api.post(`/reads/${readId}/reports/${reportId}`, input),
    invalidates: all,
  });
}

/** The leader's alone: the addresses of current seats whose reader ticked the box. */
export function useReadEmails(readId: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: keys.readEmails(readId),
    queryFn: () => api.get<W.ReadEmails>(`/reads/${readId}/emails`),
    enabled,
  });
}

/** The same addresses as a CSV's text; the server records each export. */
export function useExportReadEmails() {
  const api = useApi();
  return useWrite<OfRead, string>({
    write: ({ readId }) => api.postText(`/reads/${readId}/emails/export`),
  });
}
