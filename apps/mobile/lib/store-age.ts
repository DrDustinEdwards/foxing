// What the phone's app store says of the reader's age: asked for every signed-in reader where the store answers (Texas SB 2420
// has the app check the store's age category for each user), and again before a step that needs 18 or over. Foxing keeps only
// "under 18 or not"; the server refuses an adult step for a reader the store says is under 18.
import { useConfirmAdult, useSendAgeSignal } from "@foxing/client";
import type { AgeSignalInput } from "@foxing/types";
import * as AgeRange from "expo-age-range";
import { useEffect, useState } from "react";
import { Platform } from "react-native";

type Bounds = { lowerBound: number | null; upperBound: number | null };

/** The signal to send, or null when the store gave no age: nothing is sent then, and the reader's own word stands. */
export function ageSignal(os: string, osVersion: number, bounds: Bounds): AgeSignalInput | null {
  // Before iOS 26 there is no store answer and the library fills in "18 or over" by itself; that is not the store speaking.
  if (os === "ios" ? osVersion < 26 : os !== "android") return null;
  if (bounds.lowerBound === null && bounds.upperBound === null) return null;
  if (os !== "ios") return { source: "google", ...bounds };
  // Apple's upper bound is the gate the reader is under, where Google's is the oldest they can be. One gate of 18 is asked, so an
  // upper bound from Apple always means under 18.
  const upperBound = bounds.upperBound === null ? null : Math.min(bounds.upperBound, 17);
  return { source: "apple", lowerBound: bounds.lowerBound, upperBound };
}

/** An under-18 answer that did not reach the server stops the confirm; any other answer changes nothing the confirm needs. */
export function stopsConfirm(signal: AgeSignalInput, sent: boolean): boolean {
  return !sent && signal.upperBound !== null && signal.upperBound < 18;
}

/** Asks the store. Null when it will not say: the reader declined, the app did not come from the store, or the store is not there. */
async function askStore(): Promise<Bounds | null> {
  try {
    // Google Play shares nothing until the reader has agreed on its own screen.
    if (Platform.OS === "android" && (await AgeRange.requestAgeSignalsAccessAsync()) !== "SHARED")
      return null;
    const { lowerBound, upperBound } = await AgeRange.requestAgeRangeAsync({ threshold1: 18 });
    return { lowerBound, upperBound };
  } catch {
    return null;
  }
}

/** The store's answer as the server takes it, or null when there is none. */
async function storeSignal(): Promise<AgeSignalInput | null> {
  const bounds = await askStore();
  return bounds && ageSignal(Platform.OS, Number.parseInt(String(Platform.Version), 10), bounds);
}

/** Once for each sign-in on this phone: the store's answer goes to the server. No answer, or a send that fails, changes nothing. */
export function useStoreAge(userId: string | undefined) {
  const { run } = useSendAgeSignal();
  useEffect(() => {
    if (!userId) return;
    void storeSignal().then((signal) => signal && run(signal));
  }, [userId, run]);
}

/** "I am 18 or over": the store's answer goes to the server first, so the confirm is refused for a reader it says is under 18. */
export function useConfirmAdultHere() {
  const confirm = useConfirmAdult();
  const send = useSendAgeSignal();
  const [asking, setAsking] = useState(false);
  return {
    pending: asking || confirm.pending || send.pending,
    error: confirm.error ?? send.error,
    async fire() {
      setAsking(true);
      const signal = await storeSignal();
      setAsking(false);
      if (signal && stopsConfirm(signal, !!(await send.run(signal)))) return;
      confirm.fire();
    },
  };
}
