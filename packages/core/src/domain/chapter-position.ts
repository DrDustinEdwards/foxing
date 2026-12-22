// Which chapter a reading position is in. Only the position's file and its fraction of that file are used: web and phone count
// `position` and `totalProgression` differently, so neither may decide anything here.
import type { ChapterSpan } from "../schema";
import type { Locator } from "../validators/annotation";
import { normalizeText } from "./text";

/** A position this far through its chapter has finished it. */
export const FINISHED_AT = 0.95;

type ReadingPosition = Pick<Locator, "href" | "locations">;

/** Percent-decoded; as written when it is not valid percent-encoding (a file named "100%.xhtml"). */
export function decodeHref(href: string): string {
  try {
    return decodeURIComponent(href);
  } catch {
    return href;
  }
}

/** A href as the book's files are named: the web reader reports a file's name as stored, the phone percent-encoded, either may add an anchor. */
export function hrefKey(href: string): string {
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

/** A chapter's start, as extractChapters gives it. */
interface ChapterStart {
  href: string | null;
  startProgression: number;
}

/**
 * The pieces of the book each chapter covers, in the order of `chapters`: a chapter runs from its start to the next one's, through
 * every file in between, so a file that no chapter starts in belongs to the chapter before it. A piece's weight is the length of its
 * text. Files before the first chapter belong to none; a chapter in a file outside the reading order (a notes file opened from a
 * link) covers the rest of that file and nothing more.
 */
export function chapterSpans(
  chapters: readonly ChapterStart[],
  readingOrder: readonly string[],
  lengths: readonly number[],
): ChapterSpan[][] {
  const fileOf = fileFinder(readingOrder);
  const starts = chapters.map((c) => ({
    file: c.href === null ? -1 : fileOf(c.href),
    at: c.startProgression,
  }));
  return starts.map((start, i) => {
    const href = chapters[i].href;
    if (start.file < 0) return href === null ? [] : [{ href, from: start.at, to: 1, weight: 0 }];
    const next = starts.slice(i + 1).find((s) => s.file >= 0) ?? {
      file: readingOrder.length,
      at: 0,
    };
    const spans: ChapterSpan[] = [];
    for (let f = start.file; f <= next.file && f < readingOrder.length; f++) {
      const from = f === start.file ? start.at : 0;
      const to = f === next.file ? next.at : 1;
      if (to > from)
        spans.push({ href: readingOrder[f], from, to, weight: (lengths[f] ?? 0) * (to - from) });
    }
    return spans;
  });
}

/** The pieces of two neighboring chapters as one chapter's: pieces that meet in a file become one. */
export function joinSpans(
  first: readonly ChapterSpan[],
  second: readonly ChapterSpan[],
): ChapterSpan[] {
  const out = first.map((s) => ({ ...s }));
  for (const span of second) {
    const last = out.at(-1);
    if (last && last.href === span.href && last.to === span.from) {
      last.to = span.to;
      last.weight += span.weight;
    } else out.push({ ...span });
  }
  return out;
}

/**
 * The chapter a position is in, and how far through that chapter it is by length of text, 0 to 1. Null before the first chapter, in
 * a file no chapter covers (a pop-up note outside the reading order), or in a book whose chapters have no text (a listing).
 */
export function chapterAt<T extends { spans: ChapterSpan[] | null }>(
  chapters: readonly T[],
  position: ReadingPosition,
): { chapter: T; through: number } | null {
  const key = hrefKey(position.href);
  const p = Math.min(1, Math.max(0, position.locations?.progression ?? 0));
  for (const chapter of chapters) {
    const spans = chapter.spans ?? [];
    const at = spans.findIndex(
      (s) => hrefKey(s.href) === key && p >= s.from && (p < s.to || (p === 1 && s.to === 1)),
    );
    if (at < 0) continue;
    const total = spans.reduce((sum, s) => sum + s.weight, 0);
    const span = spans[at];
    const before = spans.slice(0, at).reduce((sum, s) => sum + s.weight, 0);
    const done = before + (span.weight * (p - span.from)) / (span.to - span.from);
    // A chapter of pictures has no text to measure: the last of its pieces is its end.
    return { chapter, through: total > 0 ? Math.min(1, done / total) : (at + 1) / spans.length };
  }
  return null;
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

/** How far through the whole book a Readium locator is, in percent to one decimal; null when it does not say. */
export function annotationPct(locator: unknown): number | null {
  const tp = (locator as { locations?: { totalProgression?: unknown } } | null)?.locations
    ?.totalProgression;
  if (typeof tp !== "number") return null;
  return Math.round(Math.min(1, Math.max(0, tp)) * 1000) / 10;
}
