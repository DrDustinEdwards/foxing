import type * as W from "@foxing/types";

type Place = Record<string, unknown>;

const file = (href: unknown) =>
  typeof href === "string" ? href.split("#")[0]!.replace(/^\//, "") : "";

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
    href: chapter.href,
    type: "application/xhtml+xml",
    title: chapter.title,
    locations: { progression: chapter.startProgression },
  };
}
