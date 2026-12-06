import AsyncStorage from "@react-native-async-storage/async-storage";

import { authClient, queryClient } from "@/lib/api";
import { cancelReminders } from "@/lib/local-notifications";
import { clearQueue } from "@/lib/sync-queue";

// Per-device settings and history that belong to the signed-in reader, not to the device.
const READER_KEYS = ["recent_searches", "notification_prefs", "reading_defaults"];

/**
 * Signs out, and only then drops the unsynced writes and the reader's local state: a sign-out that fails
 * (offline) leaves the reader signed in with their queue intact. Throws when the sign-out is refused.
 */
export async function signOutAndClear(): Promise<void> {
  const result = await authClient.signOut();
  if (result?.error) throw new Error(result.error.message ?? "Sign-out failed");
  await clearQueue();
  await cancelReminders();
  await AsyncStorage.multiRemove(READER_KEYS).catch(() => {});
  queryClient.clear();
}
