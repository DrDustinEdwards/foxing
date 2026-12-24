// Reads and seats. A write refetches the reads it changed; the read's page is the one place a seat's
// view of it lives, so every seat and schedule write invalidates it.
import type * as W from "@foxing/types";
import { type QueryKey, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useSeededQuery } from "capsomer/react/data";
import { path, qs } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useWrite } from "./query";

/** GET /reads: the one search over listed reads, a page at a time. */
export function useReads(query: Omit<W.ReadsQuery, "cursor"> = {}) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: keys.readsList(query),
    queryFn: ({ pageParam }) =>
      api.get<W.ReadsPage>(`/reads${qs({ ...query, cursor: pageParam })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** The Reads tab: the reader's own reads, then listed ones they are not in. */
export function useReadsIndex(enabled = true) {
  const api = useApi();
  return useQuery({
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
  });
}

/** Only the reads the reader has a seat in, for the web's page, whose address does the finding. */
export function useMyReads<S extends W.MyReadCard[] | undefined = undefined>(
  seed?: S,
  enabled = true,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: [...keys.readsIndex, "mine"],
      enabled,
      queryFn: () => api.get<{ reads: W.MyReadCard[] }>("/reads/mine").then((r) => r.reads),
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
      queryFn: () => api.get<W.ReadPage>(path`/reads/${idOrSlug}` + qs({ code })),
    },
    seed,
  );
}

/** Asks what ending the read, or removing `userId` from it, would give back now: null when the answer did not come. */
export function useAskRefunds() {
  const api = useApi();
  return (readId: string, why: "canceled" | "finished" | "removed", userId?: string) =>
    api.get<W.RefundsDue>(path`/reads/${readId}/refunds` + qs({ why, userId })).catch(() => null);
}

type OfRead = { readId: string };
type OfSeat = { readId: string; userId: string };
const all = (): QueryKey[] => [keys.reads];
const pages = (): QueryKey[] => [keys.readPages];
/** A read is a row of the account page's hand-over list too, so making, publishing, handing over, or deleting one rereads it. */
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
    write: ({ readId, ...fields }) => api.patch(path`/reads/${readId}`, fields),
    invalidates: all,
  });
}

/** A draft only. */
export function useDeleteRead() {
  const api = useApi();
  return useWrite<OfRead, { ok: true }>({
    write: ({ readId }) => api.delete(path`/reads/${readId}`),
    invalidates: readsAndHandover,
  });
}

function useReadMove<R>(move: string, invalidates = all) {
  const api = useApi();
  return useWrite<OfRead, R>({
    write: ({ readId }) => api.post(path`/reads/${readId}/${move}`),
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
    write: ({ readId, ...input }) => api.post(path`/reads/${readId}/pause`, input),
    invalidates: pages,
  });
}

export function useHandOverRead() {
  const api = useApi();
  return useWrite<OfRead & W.HandOverReadInput, { read: W.ReadInfo }>({
    write: ({ readId, ...input }) => api.post(path`/reads/${readId}/hand-over`, input),
    invalidates: readsAndHandover,
  });
}

/** "Start the next read with these people": a draft that invites every seat of this one. */
export function useStartNextRead() {
  const api = useApi();
  return useWrite<OfRead & W.NextReadInput, { read: W.ReadInfo }>({
    write: ({ readId, ...input }) => api.post(path`/reads/${readId}/next`, input),
    invalidates: readsAndHandover,
  });
}

export function useSetSchedule() {
  const api = useApi();
  return useWrite<OfRead & W.SetScheduleInput, { chapters: W.ReadChapterItem[] }>({
    write: ({ readId, ...input }) => api.put(path`/reads/${readId}/schedule`, input),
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
      api.patch(path`/reads/${readId}/chapters/${chapterId}`, input),
    invalidates: pages,
  });
}

// Seats and join links

/** Joins, or accepts an invitation. A `pending_payment` seat goes on to checkout. */
export function useJoinRead() {
  const api = useApi();
  return useWrite<OfRead & W.JoinReadInput, W.JoinResult>({
    write: ({ readId, ...input }) => api.post(path`/reads/${readId}/join`, input),
    invalidates: all,
  });
}

/** The read a join code opens, read before joining. */
export function useInvitePreview(code: string) {
  const api = useApi();
  return useQuery({
    queryKey: [...keys.reads, "invite", code],
    queryFn: () => api.get<W.JoinPreview>(path`/join/${code}`),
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
    write: ({ code, ...input }) => api.post(path`/join/${code}`, input),
    invalidates: () => [keys.reads],
  });
}

export function useUpdateSeat() {
  const api = useApi();
  return useWrite<OfRead & W.JoinReadInput, { seat: W.MySeat }>({
    write: ({ readId, ...input }) => api.patch(path`/reads/${readId}/seats/me`, input),
    invalidates: pages,
  });
}

/** Leaves the read, or declines an invitation to it. */
export function useLeaveRead() {
  const api = useApi();
  return useWrite<OfRead & { keepWriting?: boolean }, { ok: true }>({
    write: ({ readId, keepWriting = true }) =>
      api.delete(path`/reads/${readId}/seats/me` + qs({ keepWriting: keepWriting ? null : 0 })),
    invalidates: all,
  });
}

/** The people with a seat; the leaders may ask for another status (`requested`, `banned`, ...). */
export function useReadPeople(readId: string, status?: W.SeatStatus) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: keys.readPeople(readId, status),
    queryFn: ({ pageParam }) =>
      api.get<W.ReadPeoplePage>(path`/reads/${readId}/people` + qs({ status, cursor: pageParam })),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

function useSeatMove<V extends OfSeat, R>(move: string) {
  const api = useApi();
  return useWrite<V, R>({
    write: ({ readId, userId, ...input }) =>
      api.post(path`/reads/${readId}/seats/${userId}/${move}`, input),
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
      api.get<W.ReadReportsPage>(path`/reads/${readId}/reports` + qs({ cursor: pageParam })),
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
      api.post(path`/reads/${readId}/reports/${reportId}`, input),
    invalidates: all,
  });
}

/** The leader's alone: the addresses of current seats whose reader ticked the box. */
export function useReadEmails(readId: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: keys.readEmails(readId),
    queryFn: () => api.get<W.ReadEmails>(path`/reads/${readId}/emails`),
    enabled,
  });
}

/** The same addresses as a CSV's text; the server records each export. */
export function useExportReadEmails() {
  const api = useApi();
  return useWrite<OfRead, string>({
    write: ({ readId }) =>
      api.file("POST", path`/reads/${readId}/emails/export`).then((r) => r.text()),
  });
}
