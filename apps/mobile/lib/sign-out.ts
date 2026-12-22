import AsyncStorage from "@react-native-async-storage/async-storage";
import { onlineManager } from "@tanstack/react-query";

import { api, authClient, queryClient } from "@/lib/api";
import { clearBookFiles } from "@/lib/book-file";
import { forgetBook } from "@/lib/epub-content";
import { cancelReminders } from "@/lib/local-notifications";
import { PUSH_TOKEN_KEY } from "@/lib/push";
import { clearQueue } from "@/lib/sync-queue";

// Per-device settings and history that belong to the signed-in reader, not to the device.
const READER_KEYS = ["recent_searches", "notification_prefs", "reading_defaults", PUSH_TOKEN_KEY];

/** Drops what this phone holds for the signed-in reader: unsynced writes, book files, reminders, settings and loaded pages. */
export async function clearDevice(): Promise<void> {
  await clearQueue();
  await cancelReminders();
  await clearBookFiles().catch(() => {});
  forgetBook();
  await AsyncStorage.removeMany(READER_KEYS).catch(() => {});
  queryClient.clear();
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
  const token = await AsyncStorage.getItem(PUSH_TOKEN_KEY).catch(() => null);
  // At most three seconds: a connection that hangs must not hold the sign-out.
  const wait = new Promise((done) => setTimeout(done, 3000));
  if (token)
    await Promise.race([api.delete(`/push/${encodeURIComponent(token)}`), wait]).catch(() => {});
  await authClient.signOut().catch(() => {});
  await clearDevice();
}
