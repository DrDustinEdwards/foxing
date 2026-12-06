import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * A countdown to a fixed deadline, shared by the reader's sleep timer and the read-aloud bar's. It reads the
 * clock, so a re-render or a slow tick never drifts it; `onExpire` runs once, outside any state updater;
 * the interval is cleared on cancel, on expiry and on unmount. `remainingMs` is null while idle.
 */
export function useCountdown(onExpire: () => void, tickMs = 1000) {
  const [remainingMs, setRemainingMs] = useState<number | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const onExpireRef = useRef(onExpire);
  useLayoutEffect(() => {
    onExpireRef.current = onExpire;
  });

  const cancel = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = null;
    setRemainingMs(null);
  }, []);

  const start = useCallback(
    (totalMs: number) => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      const endAt = Date.now() + totalMs;
      setRemainingMs(totalMs);
      intervalRef.current = setInterval(() => {
        const left = Math.max(0, endAt - Date.now());
        if (left > 0) {
          setRemainingMs(left);
          return;
        }
        cancel();
        onExpireRef.current();
      }, tickMs);
    },
    [cancel, tickMs],
  );

  useEffect(
    () => () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    },
    [],
  );

  return { remainingMs, start, cancel };
}
