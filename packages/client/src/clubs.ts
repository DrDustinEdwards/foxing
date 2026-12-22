// What the club screens still read and write of a club itself. A read's page, seats and talk are reads.ts and read-talk.ts.
import type * as W from "@foxing/types";
import { keys } from "./keys";
import { useApi } from "./provider";
import { patchAll, useSeededQuery } from "capsomer/react/data";
import { useWrite } from "./query";

export function useClubsIndex<S extends W.ClubsIndex | undefined = undefined>(
  seed?: S,
  enabled = true,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.clubsIndex,
      enabled,
      queryFn: async () => {
        const [mine, discover] = await Promise.all([
          api.get<{ clubs: W.ClubCard[] }>("/clubs/mine"),
          api.get<{ clubs: W.ClubCard[] }>("/clubs"),
        ]);
        const mineIds = new Set(mine.clubs.map((c) => c.id));
        return { mine: mine.clubs, discover: discover.clubs.filter((c) => !mineIds.has(c.id)) };
      },
    },
    seed,
  );
}

export function useClubPage<S extends W.ClubPage | undefined = undefined>(
  idOrSlug: string,
  seed?: S,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.clubPage(idOrSlug),
      queryFn: () => api.get<W.ClubPage>(`/clubs/${encodeURIComponent(idOrSlug)}`),
    },
    seed,
  );
}

function patchClub(clubId: string, update: (page: W.ClubPage) => W.ClubPage) {
  return patchAll<W.ClubPage>(keys.clubPages, (page) =>
    page.club.id === clubId ? update(page) : page,
  );
}

export function useJoinClub() {
  const api = useApi();
  return useWrite<{ clubId: string }>({
    write: ({ clubId }) => api.post(`/reads/${clubId}/join`),
    invalidates: () => [keys.clubs],
  });
}

/** A moderator's edit of the club; `currentBookId` changes the book the club reads. */
export function useUpdateClub() {
  const api = useApi();
  return useWrite<{ clubId: string; currentBookId?: string | null }>({
    write: ({ clubId, ...fields }) => api.patch(`/clubs/${clubId}`, fields),
    invalidates: () => [keys.clubs],
  });
}

/** A moderator lets a reader who asked to join into the club. */
export function useApproveMember() {
  const api = useApi();
  return useWrite<{ clubId: string; userId: string }>({
    write: ({ clubId, userId }) => api.post(`/reads/${clubId}/seats/${userId}/approve`),
    invalidates: () => [keys.clubs],
  });
}

export function useLeaveClub() {
  const api = useApi();
  return useWrite<{ clubId: string }>({
    write: ({ clubId }) => api.delete(`/reads/${clubId}/seats/me`),
    invalidates: () => [keys.clubs],
  });
}

export function useCreateClub() {
  const api = useApi();
  return useWrite<
    Record<string, unknown>,
    { club: { id: string; slug: string | null; joinCode: string | null } }
  >({
    write: (input) => api.post("/clubs", input),
    invalidates: () => [keys.clubsIndex],
  });
}

export function useAddSchedule() {
  const api = useApi();
  return useWrite<{ clubId: string; chapterName: string; unlockDate: number }>({
    write: ({ clubId, ...input }) => api.post(`/clubs/${clubId}/schedule`, input),
    invalidates: () => [keys.clubPages],
  });
}

export function useRemoveSchedule() {
  const api = useApi();
  return useWrite<{ clubId: string; scheduleId: string }>({
    write: ({ clubId, scheduleId }) => api.delete(`/clubs/${clubId}/schedule/${scheduleId}`),
    optimistic: ({ clubId, scheduleId }) => [
      patchClub(clubId, (page) => ({
        ...page,
        schedule: page.schedule.filter((s) => s.id !== scheduleId),
      })),
    ],
    invalidates: () => [keys.clubPages],
  });
}
