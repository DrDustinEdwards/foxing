import AsyncStorage from "@react-native-async-storage/async-storage";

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
 * Signs out, and only then clears the device: a sign-out that fails (offline) leaves the reader signed in with
 * their queue intact. Throws when the sign-out is refused.
 * This device's push token comes off the account first, while the session still says whose it is; a miss
 * there never holds the sign-out up.
 */
export async function signOutAndClear(): Promise<void> {
  const token = await AsyncStorage.getItem(PUSH_TOKEN_KEY).catch(() => null);
  // At most three seconds: a connection that hangs must not hold the sign-out.
  const wait = new Promise((done) => setTimeout(done, 3000));
  if (token)
    await Promise.race([api.delete(`/push/${encodeURIComponent(token)}`), wait]).catch(() => {});
  const result = await authClient.signOut();
  if (result?.error) throw new Error(result.error.message ?? "Sign-out failed");
  await clearDevice();
}
