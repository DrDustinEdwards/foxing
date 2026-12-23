import { useCallback, useState } from "react";
import { decodeLocator } from "@/components/reader/readium-helpers";
import { haptic } from "@/lib/haptics";
import { useBookmarks, type useReaderWrites } from "@/lib/reader-data";

export function useReaderBookmarks({
  book,
  readId,
  writes,
  currentSpot,
  chapterTitle,
  progress,
  setToast,
}: {
  book: { id: string } | null;
  readId: string | null;
  writes: ReturnType<typeof useReaderWrites>;
  currentSpot: string | null;
  chapterTitle: string;
  progress: number;
  setToast: (message: string) => void;
}) {
  const { bookmarks } = useBookmarks(book?.id ?? null, readId);
  const [bookmarkPrompt, setBookmarkPrompt] = useState<{
    spot: string;
    suggestedName: string;
  } | null>(null);
  const isCurrentBookmarked = bookmarks.some((b) => b.spot === currentSpot);

  const onBookmarkTap = useCallback(() => {
    if (!currentSpot) return;
    const existing = bookmarks.find((b) => b.spot === currentSpot);
    if (existing) {
      writes.removeAnnotation(existing.id);
      setToast("Bookmark removed.");
      return;
    }
    haptic.light();
    const suggested = `${chapterTitle || "Bookmark"} · ${Math.round(progress * 100)}%`;
    setBookmarkPrompt({ spot: currentSpot, suggestedName: suggested });
  }, [bookmarks, writes, chapterTitle, progress, currentSpot, setToast]);

  const closePrompt = () => setBookmarkPrompt(null);
  function saveBookmark(name: string) {
    if (!bookmarkPrompt) return;
    writes.addAnnotation({
      type: "bookmark",
      visibility: "private",
      locator: decodeLocator(bookmarkPrompt.spot) ?? null,
      body: name,
    });
    setToast("Bookmark saved.");
    closePrompt();
  }

  return {
    isCurrentBookmarked,
    suggestedName: bookmarkPrompt?.suggestedName,
    closePrompt,
    saveBookmark,
    onBookmarkTap,
  };
}
