import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Streak } from "@foxing/types";
import * as Sentry from "@sentry/react-native";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { readerKey } from "@/lib/api";

export const PUSH_ASKED_KEY = "push_permission_asked";

// Shown while the app is open too: a reminder that waits is no reminder. No badge: the app keeps no count to clear one by.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

async function ensureNotificationPermission(ask = true): Promise<boolean> {
  // Android 13 shows its prompt only once a channel exists (Expo's notifications page).
  if (Platform.OS === "android")
    await Notifications.setNotificationChannelAsync("default", {
      name: "Foxing",
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  if ((await Notifications.getPermissionsAsync()).granted) return true;
  return ask && (await Notifications.requestPermissionsAsync()).granted;
}

/**
 * This device's Expo push token, or null when notifications are off or it cannot have one (an emulator,
 * Expo Go, a build with no push credentials). `ask` shows the system prompt, once per device.
 */
export async function expoPushToken(ask: boolean): Promise<string | null> {
  // Android gives a token only to a build with Firebase's file in it; without one, asking would spend the one prompt.
  if (Platform.OS === "android" && !Constants.expoConfig?.android?.googleServicesFile) return null;
  try {
    const firstAsk = ask && !(await AsyncStorage.getItem(PUSH_ASKED_KEY));
    if (firstAsk) await AsyncStorage.setItem(PUSH_ASKED_KEY, "1");
    if (!(await ensureNotificationPermission(firstAsk))) return null;
    const projectId: string | undefined =
      Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch (error) {
    Sentry.captureException(error);
    return null;
  }
}

// The last tap handled, kept for the app's life so listening again (a second sign-in) does not open it twice.
let tapSeen: string | null = null;

/**
 * Calls `open` with the data of each notification the reader taps, the one that launched the app included.
 * A handled tap is cleared from the system's "last response", so the next launch does not open it again.
 * Returns the function that stops listening.
 */
export function onNotificationTap(open: (data: Record<string, unknown>) => void): () => void {
  const handle = (response: Notifications.NotificationResponse | null) => {
    const request = response?.notification.request;
    if (!request || request.identifier === tapSeen) return;
    tapSeen = request.identifier;
    Notifications.clearLastNotificationResponse();
    open(request.content.data ?? {});
  };
  void Notifications.getLastNotificationResponseAsync().then(handle).catch(Sentry.captureException);
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  return () => subscription.remove();
}

const REMINDER_ID = "foxing-daily-reading-reminder";
const STREAK_RISK_ID = "foxing-streak-risk-8pm";
const STREAK_HOUR = 20;

/** The reminders this phone gives by itself, by the reader's choice in Settings. `reminderTime` is "HH:MM". */
export interface ReminderPrefs {
  dailyReminder: boolean;
  reminderTime: string;
  streakAtRisk: boolean;
}

export const DEFAULT_REMINDERS: ReminderPrefs = {
  dailyReminder: false,
  reminderTime: "20:00",
  streakAtRisk: false,
};

export async function readReminders(): Promise<ReminderPrefs> {
  const raw = await AsyncStorage.getItem(readerKey("reminders"));
  return { ...DEFAULT_REMINDERS, ...(raw ? (JSON.parse(raw) as Partial<ReminderPrefs>) : {}) };
}

// One change to the reminders at a time: two that crossed could leave the phone with the earlier choice.
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(change: () => Promise<T>): Promise<T> {
  const done = turn.then(change, change);
  turn = done.catch(() => undefined);
  return done;
}

/** Keeps the reader's choice and sets the reminders by it; answers as `setReminders` does. */
export function saveReminders(prefs: ReminderPrefs, streak: Streak | undefined) {
  return inTurn(async () => {
    await AsyncStorage.setItem(readerKey("reminders"), JSON.stringify(prefs));
    return schedule(streak);
  });
}

/** Cancels the app's local reminders (sign-out: the next account on this device starts with none). */
export async function cancelReminders(): Promise<void> {
  for (const id of [REMINDER_ID, STREAK_RISK_ID])
    await Notifications.cancelScheduledNotificationAsync(id).catch(Sentry.captureException);
}

/** When a streak is next at risk: this evening when today has no reading yet, else tomorrow evening. Null with no streak to lose. */
function streakRiskAt(
  streak: Pick<Streak, "currentStreak" | "lastReadDate"> | undefined,
  now: Date,
): Date | null {
  if (!streak || streak.currentStreak === 0 || streak.lastReadDate === null) return null;
  const risk = new Date(now);
  risk.setHours(STREAK_HOUR, 0, 0, 0);
  if (new Date(streak.lastReadDate).toDateString() === now.toDateString())
    risk.setDate(risk.getDate() + 1);
  return risk > now ? risk : null;
}

/**
 * Sets the reader's reminders again, from their choice and their streak: at sign-in, when either changes, and after a day's reading,
 * which moves the streak's to the next evening. False when a reminder is wanted and the phone does not allow notifications.
 */
export const setReminders = (streak: Streak | undefined) => inTurn(() => schedule(streak));

async function schedule(streak: Streak | undefined): Promise<boolean> {
  const prefs = await readReminders();
  await cancelReminders();
  // No prompt for a reader who has not opted in: the permission is asked only when a reminder is wanted.
  if (!prefs.dailyReminder && !prefs.streakAtRisk) return true;
  if (!(await ensureNotificationPermission())) return false;

  const [hour, minute] = prefs.reminderTime.split(":").map(Number) as [number, number];
  if (prefs.dailyReminder)
    await Notifications.scheduleNotificationAsync({
      identifier: REMINDER_ID,
      content: { title: "Time to read", body: "Open a book. Even five minutes counts." },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute },
    });
  const risk = prefs.streakAtRisk ? streakRiskAt(streak, new Date()) : null;
  // Skipped when the daily reminder comes at the same time.
  if (risk && !(prefs.dailyReminder && hour === STREAK_HOUR && minute === 0))
    await Notifications.scheduleNotificationAsync({
      identifier: STREAK_RISK_ID,
      content: { title: "Keep your streak going", body: "A few pages today keeps it going." },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: risk },
    });
  return true;
}
