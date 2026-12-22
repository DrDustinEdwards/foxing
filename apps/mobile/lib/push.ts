import AsyncStorage from "@react-native-async-storage/async-storage";
import { useReadsIndex, useRegisterPush } from "@foxing/client";
import { useEffect } from "react";
import { Platform } from "react-native";
import { useRouter } from "expo-router";
import { expoPushToken, onNotificationTap } from "@/lib/local-notifications";
import { notificationRoute } from "@/lib/notification-route";

/** The token this device last registered, kept so sign-out can take it off the account. */
/** A seat that is taken, not one asked for, offered or waiting on payment. */
const SEATED = new Set<string>(["active", "past_due"]);

export const PUSH_TOKEN_KEY = "push_token";

/**
 * Registers this device for push. The permission is asked at the reader's first seat in a read, not at
 * launch; once it is granted, every launch registers the token again without asking.
 */
export function usePushSignUp(signedIn: boolean) {
  const { run } = useRegisterPush();
  const mine = useReadsIndex(undefined, signedIn).data?.mine;
  const seated = mine ? mine.some((r) => SEATED.has(r.seat.status)) : null;

  useEffect(() => {
    const platform = Platform.OS;
    if (!signedIn || seated === null || (platform !== "ios" && platform !== "android")) return;
    void expoPushToken(seated).then(async (token) => {
      if (token && (await run({ token, platform }))) {
        await AsyncStorage.setItem(PUSH_TOKEN_KEY, token).catch(() => {});
      }
    });
  }, [signedIn, seated, run]);

  // A tapped push opens what it is about.
  const router = useRouter();
  useEffect(() => {
    if (!signedIn) return;
    return onNotificationTap((data) => {
      const route = notificationRoute({
        type: typeof data.type === "string" ? data.type : "",
        data,
      });
      if (route) router.push(route as never);
    });
  }, [signedIn, router]);
}
