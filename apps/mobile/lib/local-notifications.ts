import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Sentry from "@sentry/react-native";
import Constants from "expo-constants";
import { Platform } from "react-native";

type TapResponse = {
  notification: { request: { identifier: string; content: { data?: Record<string, unknown> } } };
};

type NotificationsModule = {
  setNotificationHandler: (handler: { handleNotification: () => Promise<unknown> }) => void;
  requestPermissionsAsync: () => Promise<{ status: string; granted?: boolean }>;
  getPermissionsAsync: () => Promise<{ status: string; granted?: boolean }>;
  setNotificationChannelAsync?: (
    id: string,
    channel: { name: string; importance: number },
  ) => Promise<unknown>;
  addNotificationResponseReceivedListener?: (listener: (response: TapResponse) => void) => {
    remove: () => void;
  };
  getLastNotificationResponseAsync?: () => Promise<TapResponse | null>;
  clearLastNotificationResponseAsync?: () => Promise<void>;
  getExpoPushTokenAsync?: (options: { projectId?: string }) => Promise<{ data: string }>;
  cancelAllScheduledNotificationsAsync: () => Promise<void>;
  cancelScheduledNotificationAsync: (id: string) => Promise<void>;
  scheduleNotificationAsync: (req: {
    identifier?: string;
    content: { title: string; body?: string; data?: Record<string, unknown> };
    trigger: unknown;
  }) => Promise<string>;
  // A daily trigger needs `type: "daily"` (expo-notifications 58); the enum carries that value.
  SchedulableTriggerInputTypes?: Record<string, string>;
};

let Notifications: NotificationsModule | null = null;
try {
  Notifications = require("expo-notifications") as NotificationsModule;
  // Show alerts in the foreground; they are timely (8pm streak risk).
  Notifications?.setNotificationHandler?.({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: false,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
} catch {
  Notifications = null;
}

async function ensureNotificationPermission(ask = true): Promise<boolean> {
  if (!Notifications) return false;
  try {
    const existing = await Notifications.getPermissionsAsync();
    if (existing.status === "granted" || existing.granted === true) return true;
    if (!ask) return false;
    const next = await Notifications.requestPermissionsAsync();
    return next.status === "granted" || next.granted === true;
  } catch {
    return false;
  }
}

/**
 * This device's Expo push token, or null when notifications are off or it cannot have one (an emulator,
 * Expo Go, a build with no push credentials). `ask` shows the system prompt, once per device.
 */
export async function expoPushToken(ask: boolean): Promise<string | null> {
  if (!Notifications?.getExpoPushTokenAsync) return null;
  // Android gives a token only to a build with Firebase's file in it; without one, asking would spend the one prompt.
  if (Platform.OS === "android" && !Constants.expoConfig?.android?.googleServicesFile) return null;
  try {
    // Android 13 shows its prompt only once a channel exists (Expo's notifications page); 3 is the default importance.
    if (Platform.OS === "android")
      await Notifications.setNotificationChannelAsync?.("default", {
        name: "Foxing",
        importance: 3,
      });
    const firstAsk = ask && !(await AsyncStorage.getItem("push_permission_asked"));
    if (firstAsk) await AsyncStorage.setItem("push_permission_asked", "1");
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
  const module = Notifications;
  if (!module?.addNotificationResponseReceivedListener) return () => {};
  const handle = (response: TapResponse | null) => {
    const request = response?.notification.request;
    if (!request || request.identifier === tapSeen) return;
    tapSeen = request.identifier;
    void module.clearLastNotificationResponseAsync?.().catch(() => {});
    open(request.content.data ?? {});
  };
  void module
    .getLastNotificationResponseAsync?.()
    .then(handle)
    .catch(() => {});
  const subscription = module.addNotificationResponseReceivedListener(handle);
  return () => subscription.remove();
}

const REMINDER_ID = "foxing-daily-reading-reminder";
const STREAK_RISK_ID = "foxing-streak-risk-8pm";

interface NotificationPrefs {
  master: boolean;
  dailyReminder: boolean;
  reminderTime: string;
  streakAtRisk: boolean;
}

async function readPrefs(): Promise<NotificationPrefs | null> {
  try {
    const raw = await AsyncStorage.getItem("notification_prefs");
    if (!raw) return null;
    return JSON.parse(raw) as NotificationPrefs;
  } catch {
    return null;
  }
}

function parseHhMm(value: string): { hour: number; minute: number } | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const hour = Math.min(23, Math.max(0, parseInt(m[1], 10)));
  const minute = Math.min(59, Math.max(0, parseInt(m[2], 10)));
  return { hour, minute };
}

function dailyTrigger(hour: number, minute: number) {
  return { type: Notifications?.SchedulableTriggerInputTypes?.DAILY ?? "daily", hour, minute };
}

/** Cancels the app's local reminders (sign-out: the next account on this device starts with none). */
export async function cancelReminders(): Promise<void> {
  if (!Notifications) return;
  for (const id of [REMINDER_ID, STREAK_RISK_ID]) {
    try {
      await Notifications.cancelScheduledNotificationAsync(id);
    } catch {}
  }
}

export async function rescheduleAll(): Promise<void> {
  if (!Notifications) return;
  const prefs = await readPrefs();
  await cancelReminders();
  // No prompt for a reader who has not opted in: the permission is asked only when a reminder is wanted.
  if (!prefs || prefs.master === false) return;
  const wantsDaily = !!prefs.dailyReminder;
  const wantsStreak = prefs.streakAtRisk !== false;
  if (!wantsDaily && !wantsStreak) return;
  const granted = await ensureNotificationPermission();
  if (!granted) return;

  const t = parseHhMm(prefs.reminderTime ?? "20:00") ?? { hour: 20, minute: 0 };
  if (wantsDaily) {
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: REMINDER_ID,
        content: {
          title: "Time to read",
          body: "Open a book, even five minutes counts.",
        },
        trigger: dailyTrigger(t.hour, t.minute),
      });
    } catch (e) {
      console.warn("[local-notif] reminder schedule failed:", e instanceof Error ? e.message : e);
    }
  }

  // The streak notice is skipped when the daily reminder already fires at its time (two at 20:00 would double up).
  const streakDuplicatesReminder = wantsDaily && t.hour === 20 && t.minute === 0;
  if (wantsStreak && !streakDuplicatesReminder) {
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: STREAK_RISK_ID,
        content: {
          title: "Keep your streak going",
          body: "A few pages today keeps it going.",
        },
        trigger: dailyTrigger(20, 0),
      });
    } catch (e) {
      console.warn(
        "[local-notif] streak risk schedule failed:",
        e instanceof Error ? e.message : e,
      );
    }
  }
}
