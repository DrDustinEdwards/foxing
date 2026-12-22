import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { encodeLocator } from "@/components/reader/readium-helpers";
import type { useReaderWrites } from "@/lib/reader-data";
import type { useMyBook, useReaderPage } from "@foxing/client";

// Once the book loads: open at the saved place, and put the book on the Reading shelf
// if it isn't there yet (finished and paused books stay where they are, so opening
// a finished book to look something up doesn't bounce it back).
export function useOpenReaderBook({
  readerPage,
  myBook,
  userId,
  writes,
  setProgress,
}: {
  readerPage: ReturnType<typeof useReaderPage>;
  myBook: ReturnType<typeof useMyBook>;
  userId: string | null;
  writes: ReturnType<typeof useReaderWrites>;
  setProgress: Dispatch<SetStateAction<number>>;
}) {
  // undefined until the place to open at is known; null when the book opens at its start.
  const [initialCfi, setInitialCfi] = useState<string | null | undefined>(undefined);
  const opened = useRef(false);
  // A page restored from the phone is refreshed first, since another device may have read further; a slow connection is not waited for.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 5000);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!readerPage.data || opened.current) return;
    if (readerPage.isFetching && !waited) return;
    // Waited for only while it can still come: with no connection and no saved shelf entry the book still opens.
    if (userId && myBook.isLoading) return;
    opened.current = true;
    const saved = readerPage.data.initialLocator;
    // oxlint-disable-next-line react/set-state-in-effect -- one-time seed once the book and shelf entry have loaded
    setInitialCfi(saved ? encodeLocator(saved) : null);
    if (myBook.data?.progressPct) setProgress(myBook.data.progressPct / 100);
    const status = myBook.data?.status ?? null;
    // An unknown shelf entry is not written over: the book may be finished.
    if (userId && !myBook.isPending && (!status || status === "want" || status === "abandoned")) {
      writes.saveBook({
        status: "reading",
        ...(myBook.data?.startedAt ? {} : { startedAt: Date.now() }),
      });
    }
  }, [
    readerPage.data,
    readerPage.isFetching,
    waited,
    userId,
    myBook.isLoading,
    myBook.isPending,
    myBook.data,
    writes,
    setProgress,
  ]);
  return initialCfi;
}
