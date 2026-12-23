import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { PanResponder } from "react-native";
import type { ReaderRef } from "@/components/reader/reader-types";
import { haptic } from "@/lib/haptics";
import { appendEntry, loadHistory, saveHistory, type PositionEntry } from "@/lib/position-history";

// A swipe in from the left edge. The responder closes over this holder, so it reads the latest handler without being made again.
function createSwipeResponder() {
  const swipeBack = { current: () => {} };
  const responder = PanResponder.create({
    onMoveShouldSetPanResponder: (evt, { dx, dy }) =>
      evt.nativeEvent.pageX - dx < 32 && dx > 36 && Math.abs(dx) > Math.abs(dy) * 1.5,
    onPanResponderGrant: () => swipeBack.current(),
  });
  return {
    panHandlers: responder.panHandlers,
    onSwipeBack: (act: () => void) => {
      swipeBack.current = act;
    },
  };
}

// The last 50 places in a book, the same place twice in a row as one. The ref is the list; a save two seconds after a page turn
// keeps it on the phone.
export function usePositionHistory(
  book: { id: string } | null,
  readerRef: RefObject<ReaderRef | null>,
) {
  const bookId = book?.id;
  const positionHistoryRef = useRef<PositionEntry[]>([]);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [swipe] = useState(createSwipeResponder);

  useEffect(() => {
    if (!bookId) return;
    let loaded = false;
    void loadHistory(bookId).then((rows) => {
      loaded = true;
      // A page turned before the list came goes after it.
      positionHistoryRef.current = positionHistoryRef.current.reduce(appendEntry, rows);
    });
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (loaded) void saveHistory(bookId, positionHistoryRef.current);
    };
  }, [bookId]);

  // The place gone back to is recorded again as it settles, and folds into its own entry.
  const onSwipeBack = useCallback(() => {
    const back = positionHistoryRef.current.slice(0, -1);
    const target = back.at(-1);
    if (!target || !bookId) return;
    positionHistoryRef.current = back;
    void saveHistory(bookId, back);
    readerRef.current?.goTo(target.spot);
    haptic.light();
  }, [bookId, readerRef]);
  useLayoutEffect(() => {
    swipe.onSwipeBack(onSwipeBack);
  }, [onSwipeBack, swipe]);

  function recordPosition(spot: string, chapter: string | null, progress: number) {
    if (!bookId) return;
    positionHistoryRef.current = appendEntry(positionHistoryRef.current, {
      spot,
      chapter,
      timestamp: Date.now(),
      progress,
    });
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(
      () => void saveHistory(bookId, positionHistoryRef.current),
      2000,
    );
  }

  return { positionHistoryRef, swipeHandlers: swipe.panHandlers, recordPosition };
}
