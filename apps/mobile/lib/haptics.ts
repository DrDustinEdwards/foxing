// The app's haptics, behind this phone's own switch for them.

import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";

export const HAPTICS_KEY = "haptics_enabled";

// Kept here so the storage read stays off the path of every haptic.
let cached: boolean | null = null;

export async function getHapticsEnabled(): Promise<boolean> {
  cached ??= (await AsyncStorage.getItem(HAPTICS_KEY).catch(() => null)) !== "false";
  return cached;
}

export async function setHapticsEnabled(enabled: boolean): Promise<void> {
  cached = enabled;
  await AsyncStorage.setItem(HAPTICS_KEY, String(enabled)).catch(() => {});
}

/** A phone without a motor refuses, which changes nothing for the reader. */
const fire = (impact: () => Promise<void>) =>
  void getHapticsEnabled()
    .then((on) => (on ? impact() : undefined))
    .catch(() => {});

export const haptic = {
  light: () => fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  success: () => fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
};
