import * as Sentry from "@sentry/react-native";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";

import { confirmAct } from "@/components/ui/form-parts";
import { authClient } from "@/lib/api";
import { bookFileKey, downloadedBooks, removeBookFile } from "@/lib/book-file";
import { count } from "@foxing/client/read-words";

/** The signed-in reader's books on this phone, read each time the screen comes up, and the way to take them off it. */
export function useDownloads() {
  const userId = authClient.useSession().data?.user.id ?? null;
  const [downloaded, setDownloaded] = useState<ReadonlySet<string>>(new Set());
  const look = useCallback(async () => {
    try {
      setDownloaded(new Set(userId ? await downloadedBooks(userId) : []));
    } catch (error) {
      Sentry.captureException(error);
    }
  }, [userId]);
  useFocusEffect(useCallback(() => void look(), [look]));

  /** Asks first, then takes these books off the phone. */
  function removeDownloads(bookIds: string[], done?: () => void) {
    if (!userId) return;
    const one = bookIds.length === 1;
    confirmAct({
      title: one ? "Remove this download?" : `Remove ${count(bookIds.length, "download")}?`,
      body: [
        `Your place, highlights, and notes stay. Opening ${one ? "the book" : "one of them"} here again needs a connection.`,
      ],
      action: "Remove",
      cancelLabel: "Keep",
      destructive: true,
      perform: () => {
        void Promise.all(bookIds.map((id) => removeBookFile(bookFileKey(userId, id))))
          .catch((error: unknown) => void Sentry.captureException(error))
          .then(look);
        done?.();
      },
    });
  }

  return { downloaded, removeDownloads };
}
