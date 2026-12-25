import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Sentry from "@sentry/react-native";
import { count } from "@foxing/client/read-words";
import { onlineManager } from "@tanstack/react-query";
import { Alert } from "react-native";

import { api, authClient, QUEUE, queryClient, readerId, syncNow } from "@/lib/api";
import { clearBookFiles } from "@/lib/book-file";
import { forgetBook } from "@/lib/epub-content";
import { HAPTICS_KEY } from "@/lib/haptics";
import { cancelReminders, PUSH_ASKED_KEY } from "@/lib/local-notifications";
import { PUSH_TOKEN_KEY } from "@/lib/push";
import { pagesSaved } from "@/lib/saved-pages";
import { closeStore } from "@/lib/store";
import { queued } from "./sync-queue";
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

/** Some of the reader's writes could not be sent, and signing out would delete them. */
export class UnsentWrites extends Error {
  constructor(readonly unsent: number) {
    super(`${count(unsent, "change")} could not be sent to Foxing yet.`);
  }
}

const within = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * Signs out and clears the device. With no connection it refuses, so the reader stays signed in and their unsynced
 * writes are not lost. What they wrote is sent first; when some of it could not be sent it refuses with `UnsentWrites`,
 * unless `loseUnsent` says the reader chose to lose it. Once the sign-out request is sent the phone's sign-in is
 * already gone, so the device is cleared even when the server could not be reached.
 * This device's push token comes off the account first, while the session still says whose it is; a miss
 * there never holds the sign-out up.
 */
export async function signOutAndClear(loseUnsent = false): Promise<void> {
  if (!onlineManager.isOnline())
    throw new Error("Connect to the internet to sign out, so nothing you wrote is lost.");
  // Read now: once signed out, the phone no longer knows whose it was.
  const own = readerId();
  if (own && !loseUnsent) {
    // A send that hangs is not waited for: what it has not sent is still counted.
    await Promise.race([syncNow(), within(10_000)]);
    const unsent = await queued(`reader.${own}.${QUEUE}`);
    if (unsent > 0) throw new UnsentWrites(unsent);
  }
  const token = await AsyncStorage.getItem(PUSH_TOKEN_KEY).catch(() => null);
  // At most three seconds: a connection that hangs must not hold the sign-out.
  if (token)
    await Promise.race([api.delete(`/push/${encodeURIComponent(token)}`), within(3000)]).catch(
      () => {},
    );
  await authClient.signOut().catch(() => {});
  await clearDevice(own);
}

const refused = (error: unknown) =>
  Alert.alert("Couldn't sign out", error instanceof Error ? error.message : undefined);

/** Signs out from a button. Unsent writes are lost only when the reader says so; any other refusal is said. */
export async function signOut(): Promise<void> {
  try {
    await signOutAndClear();
  } catch (error) {
    if (!(error instanceof UnsentWrites)) return refused(error);
    Alert.alert(error.message, "Signing out now deletes them from this phone.", [
      { text: "Stay signed in", style: "cancel" },
      {
        text: "Sign out and lose them",
        style: "destructive",
        onPress: () => void signOutAndClear(true).catch(refused),
      },
    ]);
  }
}
