import * as Sentry from "@sentry/react-native";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Stack, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider, initialWindowMetrics } from "react-native-safe-area-context";
import { KeyboardProvider } from "react-native-keyboard-controller";
import * as SplashScreen from "expo-splash-screen";
import { useFonts } from "expo-font";
import * as Updates from "expo-updates";
import { IconContext } from "phosphor-react-native";
import {
  Archivo_400Regular,
  Archivo_400Regular_Italic,
  Archivo_600SemiBold,
  Archivo_700Bold,
  Archivo_800ExtraBold,
  Archivo_900Black,
} from "@expo-google-fonts/archivo";
import { Literata_400Regular, Literata_400Regular_Italic } from "@expo-google-fonts/literata";
import { FoxingDataProvider, useMe, useSavedTimezone, useStreak } from "@foxing/client";
import { ErrorState } from "@/components/ui/error-state";
import { CLOSED_SCREENS } from "@/lib/closed-screens";
import { api, authClient, queryClient, queueShelfStatus, syncNow } from "@/lib/api";
import { cancelReminders, setReminders } from "@/lib/local-notifications";
import { safeBreadcrumb } from "@/lib/safe-breadcrumb";
import { usePushSignUp } from "@/lib/push";
import { useSavedPages } from "@/lib/saved-pages";
import { useStoreAge } from "@/lib/store-age";
import { PENDING_JOIN_KEY } from "@/lib/web-url";
import "../global.css";

Sentry.init({
  dsn: "https://220c70037742b3e00bbfc646fd0db591@o4511169644986368.ingest.us.sentry.io/4511428406280192",
  tracesSampleRate: 0.1,
  // A build's update channel is its EAS profile: development, preview, or production.
  environment: __DEV__ ? "development" : (Updates.channel ?? "production"),
  // At the send, where the breadcrumbs the native side kept are in the event too.
  beforeSend: (event) => ({
    ...event,
    breadcrumbs: event.breadcrumbs?.flatMap((breadcrumb) => safeBreadcrumb(breadcrumb) ?? []),
  }),
});

SplashScreen.preventAutoHideAsync().catch(() => {
  // rejects if the splash already auto-hid (fast refresh); not actionable
});

function RootLayout() {
  const {
    data: session,
    isPending: authLoading,
    refetch: refetchSession,
  } = authClient.useSession();
  const signedIn = !!session?.user;
  useSavedPages(session?.user.id ?? null);
  const me = useMe(undefined, signedIn);
  const onboarded = me.data ? me.data.profile !== null : null;
  // The server keeps the store's answer on the profile, so there is nothing to ask before one exists.
  useStoreAge(onboarded ? session?.user.id : undefined);
  const [splashTimeoutReached, setSplashTimeoutReached] = useState(false);
  const segments = useSegments();
  const router = useRouter();
  usePushSignUp(signedIn && onboarded === true);

  // Chapters open and reminders fire by the reader's own clock, so a phone that has moved says so.
  useSavedTimezone(me.data?.profile?.timezone);

  const [fontsLoaded, fontsError] = useFonts({
    ArchivoCondensed_800ExtraBold: require("../assets/fonts/ArchivoCondensed-ExtraBold.ttf"),
    Archivo_400Regular,
    Archivo_400Regular_Italic,
    Archivo_600SemiBold,
    Archivo_700Bold,
    Archivo_800ExtraBold,
    Archivo_900Black,
    Literata_400Regular,
    Literata_400Regular_Italic,
  });

  useEffect(() => {
    // The platform's own fonts stand in.
    if (fontsError) Sentry.captureException(fontsError);
  }, [fontsError]);

  useEffect(() => {
    // A session that ended by itself (it ran out, or was ended elsewhere) leaves no reminder behind for whoever signs in next.
    if (!authLoading && !signedIn) void cancelReminders();
  }, [authLoading, signedIn]);

  useEffect(() => {
    if (!signedIn) return;
    void syncNow();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void syncNow();
    });
    return () => sub.remove();
  }, [signedIn]);

  useEffect(() => {
    if (authLoading) return;
    if (signedIn && onboarded === null) return;

    const inAuthGroup = segments[0] === "(auth)";
    const inOnboarding = (segments[0] as string) === "onboarding";
    // An invite opens signed out: its preview is public, and Join saves the code and sends the person to sign in.
    const inJoin = (segments[0] as string) === "join";

    if (!signedIn) {
      if (!inAuthGroup && !inJoin) router.replace("/(auth)/login");
      return;
    }
    if (!onboarded) {
      const invite = (segments as string[])[1];
      if (inJoin && invite) void AsyncStorage.setItem(PENDING_JOIN_KEY, invite).catch(() => {});
      if (!inOnboarding) router.replace("/onboarding");
      return;
    }
    if (inJoin) void AsyncStorage.removeItem(PENDING_JOIN_KEY).catch(() => {});
    if (!inAuthGroup && !inOnboarding) return;
    // The tabs go under the invite, so Back from it has somewhere to land.
    router.replace("/(tabs)");
    void AsyncStorage.getItem(PENDING_JOIN_KEY)
      .catch(() => null)
      .then((code) => code && router.push(`/join/${encodeURIComponent(code)}`));
  }, [signedIn, onboarded, segments, authLoading, router]);

  const meFailed = signedIn && me.isError && !me.data;
  // Once it is known who is here, the screens stay up while a later sign-in is looked up.
  const [known, setKnown] = useState(false);
  if (!known && !authLoading && (!signedIn || onboarded !== null)) setKnown(true);
  const ready = splashTimeoutReached || meFailed || (known && (fontsLoaded || !!fontsError));

  // Hard ceiling so a hung font or auth call cannot freeze the splash.
  useEffect(() => {
    if (ready) return;
    const t = setTimeout(() => {
      Sentry.captureMessage("The splash timed out");
      setSplashTimeoutReached(true);
    }, 8000);
    return () => clearTimeout(t);
  }, [ready]);

  // Effect rather than onLayout, which never fires if something throws before first paint.
  useEffect(() => {
    if (!ready) return;
    SplashScreen.hideAsync().catch(Sentry.captureException);
  }, [ready]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <KeyboardProvider>
          {/* The default weight and size of every icon. */}
          <IconContext.Provider value={{ weight: "regular", size: 20 }}>
            {meFailed ? (
              <ErrorState query={me} />
            ) : !known ? (
              // The splash gave up first, and no tab opens before it is known whose it is.
              <ErrorState
                query={{ error: "slow", refetch: signedIn ? me.refetch : refetchSession }}
              />
            ) : (
              <>
                {onboarded ? <Reminders /> : null}
                <Stack screenOptions={{ headerShown: false }}>
                  {/* What is not open yet has no screen: a link or a notification that names one opens nothing. */}
                  <Stack.Protected guard={false}>
                    {CLOSED_SCREENS.map((name) => (
                      <Stack.Screen key={name} name={name} />
                    ))}
                  </Stack.Protected>
                </Stack>
              </>
            )}
            <StatusBar style="auto" />
          </IconContext.Provider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** Keeps the phone's reminders in step with the streak: a day's reading moves the streak's to the next evening. */
function Reminders() {
  const streak = useStreak().data;
  useEffect(() => {
    if (streak) void setReminders(streak).catch(Sentry.captureException);
  }, [streak]);
  return null;
}

function App() {
  return (
    <FoxingDataProvider api={api} queryClient={queryClient} statusWriter={queueShelfStatus}>
      <RootLayout />
    </FoxingDataProvider>
  );
}

export default Sentry.wrap(App);
