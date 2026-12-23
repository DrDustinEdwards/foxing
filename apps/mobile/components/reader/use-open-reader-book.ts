import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { confirmAct } from "@/components/ui/form-parts";
import { decodeLocator, encodeLocator } from "@/components/reader/readium-helpers";
import type { useReaderWrites } from "@/lib/reader-data";
import { chapterStart } from "@/lib/chapter-start";
import { useBookChapters, type useMyBook, type useReaderPage } from "@foxing/client";

// Once the book loads: open at the saved place, or at the chapter the reader came for, and put the book on the Reading shelf
// if it isn't there yet (finished and paused books stay where they are, so opening
// a finished book to look something up doesn't bounce it back).
export function useOpenReaderBook({
  readerPage,
  myBook,
  userId,
  writes,
  setProgress,
  chapterId,
  at,
  goTo,
}: {
  readerPage: ReturnType<typeof useReaderPage>;
  myBook: ReturnType<typeof useMyBook>;
  userId: string | null;
  writes: ReturnType<typeof useReaderWrites>;
  setProgress: Dispatch<SetStateAction<number>>;
  /** Set when a chapter's page sent the reader here. */
  chapterId?: string;
  /** Set when a highlight sent the reader here: its place in the book. */
  at?: string;
  goTo: (spot: string) => void;
}) {
  const chapters = useBookChapters(chapterId ? (readerPage.data?.book.id ?? "") : "");
  // undefined until the place to open at is known; null when the book opens at its start.
  const [initialSpot, setInitialSpot] = useState<string | null | undefined>(undefined);
  const opened = useRef(false);
  const stale = useRef(false);
  // A page restored from the phone is refreshed first, since another device may have read further; a slow connection is not waited for.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 5000);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!readerPage.data || opened.current) return;
    if (readerPage.isFetching && !waited) return;
    // Waited for only while it can still come, and no longer than the page: the book opens without it.
    if (userId && myBook.isLoading && !waited) return;
    // The chapter list is waited for only while it can still come, and no longer than the page: without it the book opens at the saved place.
    if (chapterId && chapters.isLoading && !waited) return;
    opened.current = true;
    stale.current = readerPage.isFetching;
    const saved =
      decodeLocator(at) ||
      (chapterId &&
        chapterStart(chapters.data?.chapters ?? [], chapterId, readerPage.data.initialLocator)) ||
      readerPage.data.initialLocator;
    // oxlint-disable-next-line react/set-state-in-effect -- one-time seed once the book and shelf entry have loaded
    setInitialSpot(saved ? encodeLocator(saved) : null);
    if (myBook.data?.progressPct) setProgress(myBook.data.progressPct / 100);
  }, [
    readerPage.data,
    readerPage.isFetching,
    waited,
    at,
    chapterId,
    chapters.isLoading,
    chapters.data,
    userId,
    myBook.isLoading,
    myBook.data,
    setProgress,
  ]);
  // Its own effect: the shelf entry can come after the book has opened. One that never comes is not written over, since the book may
  // be finished.
  const shelved = useRef(false);
  useEffect(() => {
    if (initialSpot === undefined || !myBook.data || shelved.current) return;
    shelved.current = true;
    const { status, startedAt } = myBook.data;
    if (!status || status === "want" || status === "abandoned")
      writes.saveBook({ status: "reading", ...(startedAt ? {} : { startedAt: Date.now() }) });
  }, [initialSpot, myBook.data, writes]);
  // The page as the server has it came after the book opened at the phone's own copy of the place: another device may have read on.
  useEffect(() => {
    const newest = readerPage.data?.initialLocator;
    if (!stale.current || readerPage.isFetching || !newest) return;
    stale.current = false;
    const spot = encodeLocator(newest);
    const far = (at: string | null | undefined) =>
      decodeLocator(at)?.locations?.totalProgression ?? 0;
    if (at || chapterId || far(spot) <= far(initialSpot)) return;
    confirmAct({
      title: "Go to the furthest page read?",
      body: [`You read to ${Math.round(far(spot) * 100)}% on another device.`],
      action: "Go there",
      cancelLabel: "Stay here",
      perform: () => goTo(spot),
    });
  }, [readerPage.data, readerPage.isFetching, initialSpot, at, chapterId, goTo]);
  return initialSpot;
}
