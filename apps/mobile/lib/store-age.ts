// What the phone's app store says of the reader's age: asked for every signed-in reader where the store answers (Texas SB 2420
// has the app check the store's age category for each user), and again before a step that needs 18 or older. Foxing keeps only
// "under 18 or not"; the server refuses an adult step for a reader the store says is under 18.
import { useConfirmAdult, useMe, useSendAgeSignal } from "@foxing/client";
import type { AgeSignalInput } from "@foxing/types";
import * as Sentry from "@sentry/react-native";
import * as AgeRange from "expo-age-range";
import { useEffect, useState } from "react";
import { Platform } from "react-native";

type Bounds = { lowerBound: number | null; upperBound: number | null };

/** The signal to send, or null when the store gave no age: nothing is sent then, and the reader's own word stands. */
export function ageSignal(os: string, osVersion: number, bounds: Bounds): AgeSignalInput | null {
  // Before iOS 26 there is no store answer and the library fills in "18 or older" by itself; that is not the store speaking.
  if (os === "ios" ? osVersion < 26 : os !== "android") return null;
  if (bounds.lowerBound === null && bounds.upperBound === null) return null;
  if (os !== "ios") return { source: "google", ...bounds };
  // Apple's upper bound is the gate the reader is under, where Google's is the oldest they can be. One gate of 18 is asked, so an
  // upper bound from Apple always means under 18.
  // A range that starts at 18 is an adult's, whatever gates Apple answered with.
  const adult = bounds.lowerBound !== null && bounds.lowerBound >= 18;
  const upperBound = adult || bounds.upperBound === null ? null : Math.min(bounds.upperBound, 17);
  return { source: "apple", lowerBound: bounds.lowerBound, upperBound };
}

/** An answer of under 18. */
const under18 = (signal: AgeSignalInput) => signal.upperBound !== null && signal.upperBound < 18;

/** An under-18 answer that did not reach the server stops the confirm; any other answer changes nothing the confirm needs. */
export function stopsConfirm(signal: AgeSignalInput, sent: boolean): boolean {
  return !sent && under18(signal);
}

/**
 * Asks the store. Null when it will not say: the reader declined, the app did not come from the store, or the store is not there.
 * `quiet` is the ask at sign-in, which must not put a screen in front of a reader who came to do something else: Google Play is
 * asked only for what it gives without its sharing screen (where a law has it share), and Apple only where it says age rules apply.
 */
async function askStore(quiet = false): Promise<Bounds | null> {
  try {
    if (quiet) {
      if (Platform.OS === "ios" && (await AgeRange.isEligibleForAgeFeaturesAsync()) !== true)
        return null;
    } else if (
      // Google Play shares nothing more until the reader has agreed on its own screen.
      Platform.OS === "android" &&
      (await AgeRange.requestAgeSignalsAccessAsync()) !== "SHARED"
    )
      return null;
    const { lowerBound, upperBound } = await AgeRange.requestAgeRangeAsync({ threshold1: 18 });
    return { lowerBound, upperBound };
  } catch (error) {
    // No answer either way, but a store that breaks is reported; one the reader declined, or that is not on this phone, is not.
    const code = (error as { code?: string }).code ?? "";
    if (!/USER_DECLINED|NOT_AVAILABLE/.test(code)) Sentry.captureException(error);
    return null;
  }
}

/** The store's answer as the server takes it, or null when there is none. */
async function storeSignal(quiet?: boolean): Promise<AgeSignalInput | null> {
  const bounds = await askStore(quiet);
  return bounds && ageSignal(Platform.OS, Number.parseInt(String(Platform.Version), 10), bounds);
}

/**
 * Once the reader is signed in and has a profile: an under-18 answer from the store goes to the server. An adult answer is not
 * sent from here, since it would lift "under 18" with no step taken, on whoever's phone this is; it is sent at the 18-or-over
 * step. No answer, or a send that fails, changes nothing.
 */
export function useStoreAge(userId: string | undefined) {
  const { run } = useSendAgeSignal();
  useEffect(() => {
    if (!userId) return;
    void storeSignal(true).then((signal) => {
      if (signal && under18(signal)) void run(signal);
    });
  }, [userId, run]);
}

/** Whether the reader has said they are 18 or older; null until their profile is here, so nobody is asked twice. */
export function useAdult(): boolean | null {
  const me = useMe();
  return me.isPending ? null : !!me.data?.profile?.adultConfirmedAt;
}

/** "I am 18 or older", and any other step that is for adults: the store's answer goes to the server first, so the confirm is refused for a reader it says is under 18. */
export function useConfirmAdultHere() {
  const confirm = useConfirmAdult();
  const send = useSendAgeSignal();
  const [asking, setAsking] = useState(false);
  return {
    pending: asking || confirm.pending || send.pending,
    error: confirm.error ?? send.error,
    /**
     * Asks the store, then takes the reader's own word unless they gave it before (`adult`). False when the step stops: the
     * store's under-18 answer could not be sent, or the server refused the reader's word.
     */
    async run(adult = false) {
      setAsking(true);
      const signal = await storeSignal();
      setAsking(false);
      if (signal && stopsConfirm(signal, !!(await send.run(signal)))) return false;
      return adult || !!(await confirm.run());
    },
  };
}
