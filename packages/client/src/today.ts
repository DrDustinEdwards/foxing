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

/** Where a notification's tap or its email's button goes on the web, from its `data`; null when it points nowhere. */
export function notificationPath(data: W.NotificationTarget | null | undefined): string | null {
  if (data?.readId && data.chapterId) return `/reads/${data.readId}/chapters/${data.chapterId}`;
  if (data?.readId) return `/reads/${data.readId}`;
  if (data?.clubId && data.threadId) return `/reads/${data.clubId}/t/${data.threadId}`;
  if (data?.clubId) return `/reads/${data.clubId}`;
  if (data?.conversationId) return `/messages/${data.conversationId}`;
  if (data?.page) return `/${data.page}`;
  // A reply or a mention names its thread alone: the thread's page sends the reader on to its own address.
  if (data?.threadId) return `/reads/_/t/${data.threadId}`;
  return null;
}
