import { useLayoutEffect, type RefObject } from "react";
import type { Locator } from "react-native-readium";

// A reader who leaves within the save debounce keeps the last page: the pending save is cleared and flushed.
// A layout effect, so it runs before the host's own unmount cleanup, which saves the position the flush records.
export function useFlushOnUnmount(
  timerRef: RefObject<ReturnType<typeof setTimeout> | null>,
  locatorRef: RefObject<Locator | null>,
  flush: (locator: Locator) => void,
) {
  useLayoutEffect(
    () => () => {
      if (!timerRef.current) return;
      clearTimeout(timerRef.current);
      timerRef.current = null;
      if (locatorRef.current) flush(locatorRef.current);
    },
    [timerRef, locatorRef, flush],
  );
}
