import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import {
  averageSpeed,
  closeStretch,
  resume,
  startTally,
  turnPage,
} from "@foxing/client/reading-tally";
import { decodeLocator } from "@/components/reader/readium-helpers";
import type { useReaderWrites } from "@/lib/reader-data";
import { setUserPrefs } from "@/lib/user-prefs";

interface Page {
  spot: string;
  fraction: number | null;
}

// Where the reader is, and how much they read. Both are queued on the device (they survive a crash or no signal): the place as pages
// are turned, and a stretch of reading every five minutes, when the app leaves the foreground, and on close.
export function useReadingProgress({
  writes,
  recordPosition,
}: {
  writes: ReturnType<typeof useReaderWrites>;
  recordPosition: (spot: string, progress: number) => void;
}) {
  const [currentSpot, setCurrentSpot] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  // The last page the reader stayed on, which is the place to save; null until they leave the page the book opened at.
  const pageRef = useRef<Page | null>(null);
  const savedAtRef = useRef(0);
  // The last spot queued. An idle reader's is not queued again: a fresh time on it would beat a newer place from another device.
  const queuedRef = useRef<string | null>(null);
  const tallyRef = useRef(startTally(0));
  // The timers and the cleanup run long after the render that made them, so they save through the latest one's writes.
  const writesRef = useRef(writes);
  useLayoutEffect(() => {
    writesRef.current = writes;
  });

  /** Queues the place, and says whether there was one to queue. */
  const [saveProgress] = useState(() => (): boolean => {
    const progressLocator = decodeLocator(pageRef.current?.spot);
    if (!progressLocator) return false;
    const { spot, fraction } = pageRef.current!;
    if (spot === queuedRef.current) return true;
    queuedRef.current = spot;
    writesRef.current.saveBook({
      progress: progressLocator,
      ...(fraction === null ? {} : { progressPct: Math.round(fraction * 1000) / 10 }),
    });
    return true;
  });

  useEffect(() => {
    tallyRef.current = startTally(Date.now());
    savedAtRef.current = Date.now();
    const save = () => {
      saveProgress();
      // Sessions are append-only, and the server counts the day toward the streak.
      const { session, tally } = closeStretch(tallyRef.current, Date.now());
      tallyRef.current = tally;
      if (session) writesRef.current.logSession(session);
    };
    const t = setInterval(save, 5 * 60_000);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") tallyRef.current = resume(tallyRef.current, Date.now());
      // iOS says "inactive" and then "background" on the way out: one save, at the second.
      else if (state === "background") save();
    });
    return () => {
      clearInterval(t);
      sub.remove();
      save();
    };
  }, [saveProgress]);

  function onPlace(spot: string, fraction: number | null) {
    setCurrentSpot(spot);
    if (fraction !== null) setProgress(fraction);
  }

  function onSettle(page: Page & { words: number; jumped: boolean }) {
    const now = Date.now();
    pageRef.current = page;
    recordPosition(page.spot, page.fraction ?? progress);
    const before = tallyRef.current;
    tallyRef.current = turnPage(before, now, page.words, page.jumped);
    const speed = averageSpeed(tallyRef.current);
    if (speed !== null && tallyRef.current.speeds !== before.speeds)
      void setUserPrefs({ calibratedWpm: speed });
    if (now - savedAtRef.current >= 5000) {
      savedAtRef.current = now;
      saveProgress();
    }
  }

  return { currentSpot, progress, setProgress, saveProgress, onPlace, onSettle };
}
