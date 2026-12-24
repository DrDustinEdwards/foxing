import { type Href, useRouter } from "expo-router";

/** The way back from a screen; one opened from outside the app has nothing under it, and goes to `home`. */
export function useLeave(home: Href = "/(tabs)") {
  const router = useRouter();
  return () => (router.canGoBack() ? router.back() : router.replace(home));
}
