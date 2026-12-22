import type * as W from "@foxing/types";

type Place = Record<string, unknown>;

/** A file's name as the book stores it. The chapter list has it as stored; the phone's reader reports it percent-encoded. */
function file(href: unknown): string {
  if (typeof href !== "string") return "";
  const path = href.split("#")[0]!.replace(/^(?:\.?\/)+/, "");
  try {
    return decodeURIComponent(path).normalize("NFC");
  } catch {
    return path.normalize("NFC");
  }
}

/**
 * Whether the reader's saved place is in this chapter, by the read's own record: they reached it, have not finished it, and reached
 * none after it. A chapter can run over several files, which only the server can tell, so this is asked before a jump to its start.
 */
function readingNow(chapter: W.ReaderChapter, later: W.ReaderChapter[] = []): boolean {
  return !!chapter.reachedAt && !chapter.finishedAt && later.every((c) => !c.reachedAt);
}

/** The reader, at the saved place when it is already in this chapter and at the chapter's first line when not. */
export function readerPath(bookId: string, chapter: W.ReaderChapter, later?: W.ReaderChapter[]) {
  const path = `/reader/${bookId}`;
  return readingNow(chapter, later)
    ? path
    : `${path}?chapter=${encodeURIComponent(chapter.chapterId)}`;
}

/**
 * Where the reader opens when a chapter was asked for: the saved place when it is already inside that chapter, else the chapter's
 * first line. Null when the chapter is not in the list or the book has no text.
 */
export function chapterStart(
  chapters: W.BookChapter[],
  chapterId: string,
  saved: Place | null,
): Place | null {
  const at = chapters.findIndex((c) => c.id === chapterId);
  const chapter = chapters[at];
  if (!chapter?.href) return null;
  const next = chapters[at + 1];
  const here = file(chapter.href);
  const progression = (saved?.locations as { progression?: number } | undefined)?.progression ?? 0;
  const end = next && file(next.href) === here ? next.startProgression : Infinity;
  if (
    saved &&
    file(saved.href) === here &&
    progression >= chapter.startProgression &&
    progression < end
  )
    return saved;
  return {
    href: here.split("/").map(encodeURIComponent).join("/"),
    type: "application/xhtml+xml",
    title: chapter.title,
    locations: { progression: chapter.startProgression },
  };
}
