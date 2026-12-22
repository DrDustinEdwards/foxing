// Today, and where a notification leads.
import type * as W from "@foxing/types";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useSeededQuery } from "capsomer/react/data";

export function useToday<S extends W.TodayPage | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useSeededQuery(
    { queryKey: keys.today, queryFn: () => api.get<W.TodayPage>("/today") },
    seed,
  );
}

/** "From the leader: an intro and 2 notes." for the chapter a read shows today; null when the leader added nothing. */
export function fromLeader(t: Pick<W.TodayRead, "hasIntro" | "leaderNoteCount">): string | null {
  const added = [
    t.hasIntro ? "an intro" : null,
    t.leaderNoteCount > 0
      ? `${t.leaderNoteCount} ${t.leaderNoteCount === 1 ? "note" : "notes"}`
      : null,
  ].filter(Boolean);
  return added.length > 0 ? `From the leader: ${added.join(" and ")}.` : null;
}

/** Where a notification's tap or its email's button goes on the web, from its `data`; null when it points nowhere. */
export function notificationPath(data: W.NotificationTarget | null | undefined): string | null {
  if (data?.readId && data.chapterId) return `/reads/${data.readId}/chapters/${data.chapterId}`;
  if (data?.readId) return `/reads/${data.readId}`;
  return null;
}
