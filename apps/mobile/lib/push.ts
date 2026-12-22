import AsyncStorage from "@react-native-async-storage/async-storage";
import { useClubsIndex, useRegisterPush } from "@foxing/client";
import { useEffect } from "react";
import { Platform } from "react-native";
import { useRouter } from "expo-router";
import { expoPushToken, onNotificationTap } from "@/lib/local-notifications";
import { notificationRoute } from "@/lib/notification-route";

/** The token this device last registered, kept so sign-out can take it off the account. */
export const PUSH_TOKEN_KEY = "push_token";

/**
 * Registers this device for push. The permission is asked at the reader's first seat in a club, not at
 * launch; once it is granted, every launch registers the token again without asking.
 */
export function usePushSignUp(signedIn: boolean) {
  const { run } = useRegisterPush();
  const mine = useClubsIndex(undefined, signedIn).data?.mine;
  const seated = mine ? mine.length > 0 : null;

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
