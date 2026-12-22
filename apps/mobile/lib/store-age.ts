// What the phone's app store says of the reader's age, asked before a step that needs 18 or over. Foxing keeps only "under 18 or
// not"; the server refuses the step for a reader the store says is under 18.
import { useConfirmAdult, useSendAgeSignal } from "@foxing/client";
import type { AgeSignalInput } from "@foxing/types";
import * as AgeRange from "expo-age-range";
import { useState } from "react";
import { Platform } from "react-native";

type Bounds = { lowerBound: number | null; upperBound: number | null };

/** The signal to send, or null when the store gave no age: nothing is sent then, and the reader's own word stands. */
export function ageSignal(os: string, osVersion: number, bounds: Bounds): AgeSignalInput | null {
  // Before iOS 26 there is no store answer and the library fills in "18 or over" by itself; that is not the store speaking.
  if (os === "ios" ? osVersion < 26 : os !== "android") return null;
  if (bounds.lowerBound === null && bounds.upperBound === null) return null;
  return { source: os === "ios" ? "apple" : "google", ...bounds };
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

/** "I am 18 or over": the store's answer goes to the server first, so the confirm is refused for a reader it says is under 18. */
export function useConfirmAdultHere() {
  const confirm = useConfirmAdult();
  const send = useSendAgeSignal();
  const [asking, setAsking] = useState(false);
  return {
    pending: asking || confirm.pending || send.pending,
    error: confirm.error,
    async fire() {
      setAsking(true);
      const bounds = await askStore();
      setAsking(false);
      const signal =
        bounds && ageSignal(Platform.OS, Number.parseInt(String(Platform.Version), 10), bounds);
      // A signal that could not be sent does not block the reader: the server still has what the store said before, if anything.
      if (signal) await send.run(signal);
      confirm.fire();
    },
  };
}
