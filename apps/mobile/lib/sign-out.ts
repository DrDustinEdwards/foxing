import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Sentry from "@sentry/react-native";
import { onlineManager } from "@tanstack/react-query";

import { api, authClient, QUEUE, queryClient, readerId } from "@/lib/api";
import { clearBookFiles } from "@/lib/book-file";
import { forgetBook } from "@/lib/epub-content";
import { HAPTICS_KEY } from "@/lib/haptics";
import { cancelReminders, PUSH_ASKED_KEY } from "@/lib/local-notifications";
import { PUSH_TOKEN_KEY } from "@/lib/push";
import { pagesSaved } from "@/lib/saved-pages";
import { closeStore } from "@/lib/store";
import { PENDING_JOIN_KEY } from "./web-url";

/** What belongs to the phone, not to a reader. Everything else in its storage goes with the reader. */
const PHONE_KEYS = [HAPTICS_KEY, PUSH_ASKED_KEY, PENDING_JOIN_KEY];

/** What another reader wrote and has not sent yet: it waits for them to sign in again. */
const waitsForAnother = (key: string, own: string | null) =>
  key.startsWith("reader.") && key.endsWith(`.${QUEUE}`) && key !== `reader.${own}.${QUEUE}`;

/** Drops what this phone holds for its readers: unsynced writes, settings, book files, reminders, and loaded pages. */
export async function clearDevice(own = readerId()): Promise<void> {
  // The loaded pages first: a save of them after this finds none, so the folder deleted below stays gone.
  queryClient.clear();
  forgetBook();
  await pagesSaved();
  const steps = await Promise.allSettled([
    AsyncStorage.getAllKeys().then((all) =>
      AsyncStorage.removeMany(
        all.filter((key) => !PHONE_KEYS.includes(key) && !waitsForAnother(key, own)),
      ),
    ),
    clearBookFiles(),
    cancelReminders(),
    closeStore(),
  ]);
  for (const step of steps) if (step.status === "rejected") Sentry.captureException(step.reason);
}

/**
 * Signs out and clears the device. With no connection it refuses, so the reader stays signed in and their unsynced
 * writes are not lost. Once the request is sent the phone's sign-in is already gone, so the device is cleared
 * even when the server could not be reached.
 * This device's push token comes off the account first, while the session still says whose it is; a miss
 * there never holds the sign-out up.
 */
export async function signOutAndClear(): Promise<void> {
  if (!onlineManager.isOnline())
    throw new Error("Connect to the internet to sign out, so nothing you wrote is lost.");
  // Read now: once signed out, the phone no longer knows whose it was.
  const own = readerId();
  const token = await AsyncStorage.getItem(PUSH_TOKEN_KEY).catch(() => null);
  // At most three seconds: a connection that hangs must not hold the sign-out.
  const wait = new Promise((done) => setTimeout(done, 3000));
  if (token)
    await Promise.race([api.delete(`/push/${encodeURIComponent(token)}`), wait]).catch(() => {});
  await authClient.signOut().catch(() => {});
  await clearDevice(own);
}
