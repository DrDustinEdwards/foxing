// Today, and the phone's push registration.
import type * as W from "@foxing/types";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useSeededQuery } from "capsomer/react/data";
import { useWrite } from "./query";

export function useToday<S extends W.TodayPage | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useSeededQuery(
    { queryKey: keys.today, queryFn: () => api.get<W.TodayPage>("/today") },
    seed,
  );
}

/** At every launch once permission is granted, and when the token changes. The server takes the token off any other account. */
export function useRegisterPush() {
  const api = useApi();
  return useWrite<W.RegisterPushInput>({
    write: (input) => api.post("/push/register", { ...input }),
  });
}

/** Before sign-out, while still signed in. */
export function useUnregisterPush() {
  const api = useApi();
  return useWrite<{ token: string }>({
    write: ({ token }) => api.delete(`/push/${encodeURIComponent(token)}`),
  });
}

/** Where a notification's tap or its email's button goes on the web, from its `data`; null when it points nowhere. */
export function notificationPath(data: W.NotificationTarget | null | undefined): string | null {
  if (data?.readId && data.chapterId) return `/reads/${data.readId}/chapters/${data.chapterId}`;
  if (data?.readId) return `/reads/${data.readId}`;
  if (data?.threadId) return `/clubs/threads/${data.threadId}`;
  return null;
}
