import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { getUserPrefs } from "@/lib/user-prefs";

const KEEP_AWAKE = "foxing-reader";

/**
 * The top and bottom bars show on tap and hide themselves three seconds after they were last touched, never under a finger, and never
 * while a screen reader is on: finding a button by swiping takes longer than that.
 */
export function useReaderChrome(ready: boolean) {
  const [chrome, setChrome] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [screenReader, setScreenReader] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then(setScreenReader);
    const sub = AccessibilityInfo.addEventListener("screenReaderChanged", setScreenReader);
    return () => sub.remove();
  }, []);

  const hold = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);
  const hideSoon = useCallback(() => {
    hold();
    if (!screenReader) timerRef.current = setTimeout(() => setChrome(false), 3000);
  }, [hold, screenReader]);
  useEffect(() => {
    if (chrome) hideSoon();
    return hold;
  }, [chrome, hideSoon, hold]);

  const [wasReady, setWasReady] = useState(false);
  if (ready !== wasReady) {
    setWasReady(ready);
    if (ready) setChrome(true);
  }

  // The screen stays on while a book is open, for a reader who asked for that in Settings.
  useEffect(() => {
    let closed = false;
    const release = () => void deactivateKeepAwake(KEEP_AWAKE).catch(() => {});
    void (async () => {
      if (!(await getUserPrefs()).keepAwake || closed) return;
      await activateKeepAwakeAsync(KEEP_AWAKE);
      // Left before the activation resolved: release it now, or the screen stays awake.
      if (closed) release();
    })().catch(() => {});
    return () => {
      closed = true;
      release();
    };
  }, []);

  const toggleChrome = useCallback(() => setChrome((v) => !v), []);

  /** For the view around the bars: `onTouchStart` and the rest never take a touch from what is under them. */
  const barTouches = { onTouchStart: hold, onTouchEnd: hideSoon, onTouchCancel: hideSoon };
  return { chrome, toggleChrome, barTouches };
}
