import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "expo-router";
import { useCountdown } from "@/components/reader/use-countdown";
import type { SleepTimerOption } from "@/components/reader/sleep-timer-sheet";

/** The reader's one sleep timer: when it ends, reading aloud stops, the place is saved, and the book closes. */
export function useSleepTimer({
  saveProgress,
  stopListening,
  setToast,
}: {
  saveProgress: () => boolean;
  stopListening: () => void;
  setToast: (m: string) => void;
}) {
  const router = useRouter();
  const [sleepSheetOpen, setSleepSheetOpen] = useState(false);
  const [sleepTimer, setSleepTimer] = useState<SleepTimerOption | null>(null);
  const leaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (leaveRef.current) clearTimeout(leaveRef.current);
    },
    [],
  );

  const expireSleepTimer = useCallback(() => {
    setSleepTimer(null);
    stopListening();
    if (saveProgress()) setToast("Your place is saved.");
    // Long enough to read the toast before the library covers it.
    leaveRef.current = setTimeout(() => router.replace("/(tabs)/library"), 1200);
  }, [router, saveProgress, stopListening, setToast]);

  const { remainingMs, start, cancel } = useCountdown(expireSleepTimer);

  /** Sets the timer; null turns it off. */
  function onPickSleepOption(option: SleepTimerOption | null) {
    setSleepSheetOpen(false);
    setSleepTimer(option);
    if (option?.kind === "minutes") start(option.minutes * 60_000);
    else cancel();
  }

  return {
    sleepSheetOpen,
    setSleepSheetOpen,
    sleepTimer,
    sleepRemainingMs: remainingMs,
    expireSleepTimer,
    onPickSleepOption,
  };
}
