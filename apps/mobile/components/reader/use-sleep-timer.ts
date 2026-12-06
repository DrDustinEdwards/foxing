import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useRouter } from "expo-router";
import { useCountdown } from "@/components/reader/use-countdown";
import type { SleepTimerOption } from "@/components/reader/sleep-timer-sheet";

// Sleep timer, sheet visibility, active option, and remaining ms for the
// countdown badge. The countdown itself is useCountdown (the read-aloud bar's too).
export function useSleepTimer(
  saveProgressRef: RefObject<() => void>,
  setToast: (m: string) => void,
) {
  const router = useRouter();
  const [sleepSheetOpen, setSleepSheetOpen] = useState(false);
  const [sleepTimer, setSleepTimer] = useState<SleepTimerOption | null>(null);
  const sleepNavTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const expireSleepTimer = useCallback(async () => {
    setSleepTimer(null);
    try {
      saveProgressRef.current();
    } catch {}
    setToast("Your place is saved.");
    // Brief delay so the toast registers before the reader unmounts and
    // the library tab paints over it.
    sleepNavTimerRef.current = setTimeout(() => {
      router.replace("/(tabs)/library" as never);
    }, 1200);
  }, [router, saveProgressRef, setToast]);

  const countdown = useCountdown(() => void expireSleepTimer());
  const { start: startCountdown, cancel: cancelCountdown } = countdown;

  const onPickSleepOption = useCallback(
    (opt: SleepTimerOption) => {
      setSleepSheetOpen(false);
      cancelCountdown();
      if (opt.kind === "cancel") {
        setSleepTimer(null);
        return;
      }
      setSleepTimer(opt);
      if (opt.kind !== "end_of_chapter") startCountdown(opt.minutes * 60_000);
    },
    [cancelCountdown, startCountdown],
  );

  useEffect(
    () => () => {
      if (sleepNavTimerRef.current) clearTimeout(sleepNavTimerRef.current);
    },
    [],
  );

  return {
    sleepSheetOpen,
    setSleepSheetOpen,
    sleepTimer,
    sleepRemainingMs: countdown.remainingMs,
    expireSleepTimer,
    onPickSleepOption,
  };
}
