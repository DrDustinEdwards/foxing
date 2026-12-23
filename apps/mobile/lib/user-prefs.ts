import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Sentry from "@sentry/react-native";
import { readerKey } from "@/lib/api";

/** The reader's own settings that live on the phone, and the pace it has measured. */
export interface UserPrefs {
  speedUnit: "wpm" | "pages_per_hour";
  /** The screen stays on while a book is open. */
  keepAwake: boolean;
  calibratedWpm: number | null;
}

export const DEFAULT_USER_PREFS: UserPrefs = {
  speedUnit: "wpm",
  keepAwake: false,
  calibratedWpm: null,
};

export async function getUserPrefs(): Promise<UserPrefs> {
  try {
    const raw = await AsyncStorage.getItem(readerKey("settings"));
    return { ...DEFAULT_USER_PREFS, ...(raw ? (JSON.parse(raw) as Partial<UserPrefs>) : {}) };
  } catch (error) {
    Sentry.captureException(error);
    return DEFAULT_USER_PREFS;
  }
}

export async function setUserPrefs(change: Partial<UserPrefs>): Promise<void> {
  try {
    const next = { ...(await getUserPrefs()), ...change };
    await AsyncStorage.setItem(readerKey("settings"), JSON.stringify(next));
  } catch (error) {
    Sentry.captureException(error);
  }
}
