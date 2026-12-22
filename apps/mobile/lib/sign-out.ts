import AsyncStorage from "@react-native-async-storage/async-storage";

import { api, authClient, queryClient } from "@/lib/api";
import { clearBookFiles } from "@/lib/book-file";
import { cancelReminders } from "@/lib/local-notifications";
import { PUSH_TOKEN_KEY } from "@/lib/push";
import { clearQueue } from "@/lib/sync-queue";

// Per-device settings and history that belong to the signed-in reader, not to the device.
const READER_KEYS = ["recent_searches", "notification_prefs", "reading_defaults", PUSH_TOKEN_KEY];

/**
 * Signs out, and only then drops the unsynced writes, the book files and the reader's local state: a sign-out that fails
 * (offline) leaves the reader signed in with their queue intact. Throws when the sign-out is refused.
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
  await clearQueue();
  await cancelReminders();
  await clearBookFiles().catch(() => {});
  await AsyncStorage.removeMany(READER_KEYS).catch(() => {});
  queryClient.clear();
}
