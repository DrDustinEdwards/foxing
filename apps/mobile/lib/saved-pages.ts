// What the reader last saw, kept on the phone so the app and its books open with no connection. One file per
// reader, in the reader's own folder, so sign-out deletes it with the book files.

import { keys } from "@foxing/client";
import * as Sentry from "@sentry/react-native";
import { dehydrate, hydrate, type DehydratedState, type QueryKey } from "@tanstack/react-query";
import * as FileSystem from "expo-file-system/legacy";
import { useEffect } from "react";
import { AppState } from "react-native";

import { queryClient } from "@/lib/api";
import { makeReaderFolder, moveLastFiles, readerFolder } from "@/lib/book-file";

// The pages kept: the account, the shelf, what was bought, and each opened book with its chapters and notes. Search results and the like are not.
const KEPT: readonly (readonly string[])[] = [
  keys.me,
  keys.library,
  keys.readerPages,
  ["books", "chapters"],
  keys.allAnnotations,
  keys.orders,
];
// Kept pages stay loaded while the app runs; otherwise one nobody is looking at is dropped after five minutes, and the next save would lose it.
for (const root of KEPT) queryClient.setQueryDefaults(root, { gcTime: Number.POSITIVE_INFINITY });

const isKept = (key: QueryKey) => KEPT.some((root) => root.every((part, i) => key[i] === part));

async function read(file: string): Promise<DehydratedState | null> {
  await moveLastFiles();
  if (!(await FileSystem.getInfoAsync(file)).exists) return null;
  try {
    return JSON.parse(await FileSystem.readAsStringAsync(file)) as DehydratedState;
  } catch {
    await FileSystem.deleteAsync(file, { idempotent: true });
    return null;
  }
}

async function save(userId: string, file: string): Promise<void> {
  const pages = dehydrate(queryClient, {
    // A page whose last refresh failed still has its data, and is kept.
    shouldDehydrateQuery: (q) => q.state.data !== undefined && isKept(q.queryKey),
    shouldDehydrateMutation: () => false,
  });
  // Nothing loaded means the reader signed out a moment ago: their folder is about to go and stays gone.
  if (pages.queries.length === 0) return;
  // Restored as good but due a refresh, so a saved reading position is replaced by the server's as soon as there is a connection.
  for (const q of pages.queries)
    q.state = {
      ...q.state,
      status: "success",
      error: null,
      fetchStatus: "idle",
      isInvalidated: true,
    };
  await makeReaderFolder(userId);
  // Through a side file, so a save cut short never leaves half a file.
  await FileSystem.writeAsStringAsync(`${file}.new`, JSON.stringify(pages));
  await FileSystem.deleteAsync(file, { idempotent: true });
  await FileSystem.moveAsync({ from: `${file}.new`, to: file });
}

let saving: Promise<void> = Promise.resolve();
/** Settles once the last save has ended, so sign-out does not delete the folder under it. */
export const pagesSaved = () => saving;

// Whose pages are loaded now. A sign-in that ended without a sign-out (expired) leaves them loaded for the next reader.
let loadedFor: string | null = null;

/** Restores the signed-in reader's saved pages, then keeps them saved as they change. */
export function useSavedPages(userId: string | null): void {
  useEffect(() => {
    if (!userId) return;
    if (loadedFor && loadedFor !== userId) queryClient.clear();
    loadedFor = userId;
    const file = `${readerFolder(userId)}pages.json`;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stop = () => {};
    let ended = false;
    const saveNow = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      saving = saving
        // Waited for the save before it: by now another reader's pages may be the ones loaded.
        .then(() => (loadedFor === userId ? save(userId, file) : undefined))
        .catch((error) => void Sentry.captureException(error));
    };
    void read(file).then((pages) => {
      if (ended) return;
      // Fills only what is not already loaded: anything fetched since launch is newer and stays.
      if (pages) hydrate(queryClient, pages);
      const cache = queryClient.getQueryCache().subscribe((event) => {
        if (event.type !== "updated" || event.action.type !== "success") return;
        if (!isKept(event.query.queryKey)) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(saveNow, 5000);
      });
      // Leaving the app saves at once: it may be closed before the timer runs.
      const app = AppState.addEventListener("change", (state) => {
        if (state !== "active" && timer) saveNow();
      });
      stop = () => {
        cache();
        app.remove();
      };
    });
    return () => {
      ended = true;
      stop();
      if (timer) clearTimeout(timer);
    };
  }, [userId]);
}
