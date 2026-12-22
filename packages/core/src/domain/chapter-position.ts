// Which chapter a reading position is in. Only the position's file and its fraction of that file are used: web and phone count
// `position` and `totalProgression` differently, so neither may decide anything here.
import type { Locator } from "../validators/annotation";
import { normalizeText } from "./text";

const FINISHED_AT = 0.95;

/** The fields of a chapter that place it; a listing's chapters have no file. */
interface ChapterPlace {
  href: string | null;
  startProgression: number;
}

export interface ChapterList<T extends ChapterPlace> {
  chapters: readonly T[];
  /** The book's files in reading order. A file that no chapter starts in belongs to the chapter before it. */
  readingOrder: readonly string[];
}

type ReadingPosition = Pick<Locator, "href" | "locations">;

/** Percent-decoded; as written when it is not valid percent-encoding (a file named "100%.xhtml"). */
export function decodeHref(href: string): string {
  try {
    return decodeURIComponent(href);
  } catch {
    return href;
  }
}

// The web reader reports a file's name as stored, the phone reports it percent-encoded.
function hrefKey(href: string): string {
  return decodeHref(href.split("#")[0])
    .replace(/^(?:\.?\/)+/, "")
    .normalize("NFC");
}

/** Finds a href in a list of files: as written first, then ignoring how it is encoded. -1 when it is not there. */
export function fileFinder(files: readonly string[]): (href: string) => number {
  const exact = new Map(files.map((f, i) => [f, i]));
  const byKey = new Map(files.map((f, i) => [f.normalize("NFC"), i]));
  return (href) => exact.get(href) ?? byKey.get(hrefKey(href)) ?? -1;
}

interface Located<T> {
  /** The chapters that have a place in the reading order, sorted by it. */
  placed: { chapter: T; file: number; start: number }[];
  index: number;
  file: number;
  lastFile: number;
  progression: number;
}

function locate<T extends ChapterPlace>(
  book: ChapterList<T>,
  position: ReadingPosition,
): Located<T> {
  const inOrder = fileFinder(book.readingOrder)(position.href) >= 0;
  // A file outside the reading order (a pop-up note) stands alone: only a chapter that starts in it can match.
  const files = inOrder ? book.readingOrder : [position.href];
  const fileOf = fileFinder(files);
  const file = fileOf(position.href);
  const progression = position.locations?.progression ?? 0;
  const placed = book.chapters
    .flatMap((chapter) => {
      const at = chapter.href === null ? -1 : fileOf(chapter.href);
      return at < 0 ? [] : [{ chapter, file: at, start: chapter.startProgression }];
    })
    .sort((a, b) => a.file - b.file || a.start - b.start);
  const index =
    placed.filter((c) => c.file < file || (c.file === file && c.start <= progression)).length - 1;
  return { placed, index, file, lastFile: files.length - 1, progression };
}

/** The chapter a position is in; null before the first chapter, or in a file the reading order and the chapters do not have. */
export function chapterAt<T extends ChapterPlace>(
  book: ChapterList<T>,
  position: ReadingPosition,
): T | null {
  const { placed, index } = locate(book, position);
  return placed[index]?.chapter ?? null;
}

/**
 * What saving a position records. Reached: the chapter it is in, and never the ones jumped over. Finished: that chapter from 95 percent of
 * its span, and the one before it when `reachedIds` (this trip's reached chapters) already has it; part headings and the like in between are
 * passed over. A chapter that runs over several files is measured in its last one.
 */
export function chaptersReached<T extends ChapterPlace & { id: string; isBody: boolean }>(
  book: ChapterList<T>,
  position: ReadingPosition,
  reachedIds: ReadonlySet<string>,
): { reached: T[]; finished: T[] } {
  const { placed, index, file, lastFile, progression } = locate(book, position);
  if (index < 0) return { reached: [], finished: [] };
  const finished: T[] = [];
  for (let i = index - 1; i >= 0; i--) {
    const { chapter } = placed[i];
    if (reachedIds.has(chapter.id)) finished.unshift(chapter);
    if (chapter.isBody) break;
  }

  const current = placed[index];
  const next = placed[index + 1];
  const from = current.file === file ? current.start : 0;
  const to = next?.file === file ? next.start : 1;
  const endsInThisFile = next
    ? next.file === file || (next.file === file + 1 && next.start === 0)
    : file === lastFile;
  if (endsInThisFile && progression >= from + (to - from) * FINISHED_AT)
    finished.push(current.chapter);
  return { reached: [current.chapter], finished };
}

function titleKey(title: string): string {
  return normalizeText(title).replace(/^(?:chapter|ch)(?=\s|\d|$)\s*/, "");
}

/** The one chapter with this title, ignoring case, punctuation and "Chapter" or "Ch."; null when none or several have it. */
export function chapterByTitle<T extends { title: string }>(
  chapters: readonly T[],
  title: string,
): T | null {
  const key = titleKey(title);
  const matches = key ? chapters.filter((c) => titleKey(c.title) === key) : [];
  return matches.length === 1 ? matches[0] : null;
}
