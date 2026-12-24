// A book as its chapters and their reading times, for Today, the book page, the club, and the finished screens.
import type * as W from "@foxing/types";
import { normalizeHref } from "./chapter-start";

/** The chapters a reader reads, in order: front and back matter are not counted. */
export const bodyChapters = (data: W.BookChapters | undefined): W.BookChapter[] =>
  data?.chapters.filter((c) => c.isBody) ?? [];

export const minutesOf = (chapters: W.BookChapter[]): number =>
  chapters.reduce((sum, c) => sum + (c.minutes ?? 0), 0);

/** "11 minutes", "about 4 hours": past an hour and a half a count of minutes says little. */
export function readingTime(minutes: number): string {
  if (minutes < 90) return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  return `about ${Math.round(minutes / 60)} hours`;
}

/**
 * How many chapters are behind a reader whose shelf says `percent` of the book: every chapter that ends at or before that place,
 * each taking the share of the book that its reading time is.
 */
export function chaptersRead(chapters: W.BookChapter[], percent: number): number {
  const total = minutesOf(chapters);
  if (total === 0) return Math.floor((chapters.length * percent) / 100);
  let done = 0;
  let read = 0;
  for (const c of chapters) {
    done += c.minutes ?? 0;
    // A page or two short of the end still counts.
    if ((done / total) * 100 > percent + 0.5) break;
    read++;
  }
  return read;
}

/** Digits, or a Roman numeral as it is written: "XIV", not a word of its letters such as "Civil". */
const NUMERAL =
  /^(\d*|(?=[ivxlc])(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})|c{1,3}(xc|xl|l?x{0,3})(ix|iv|v?i{0,3}))$/i;

/** A chapter in words: its own title, or its number when the title is only a numeral. */
export function chapterName(chapter: { title: string }, number: number): string {
  return NUMERAL.test(chapter.title.trim().replace(/\.$/, ""))
    ? `Chapter ${number}`
    : chapter.title;
}

/**
 * The chapter the reader's page is in, and how far through it they are (0 to 1). Null where the page's file starts no chapter:
 * only the server can tell which one a chapter that runs over several files is in.
 */
export function chapterAt(
  chapters: W.BookChapter[],
  href: string,
  progression: number,
): { chapter: W.BookChapter; through: number } | null {
  const here = normalizeHref(href);
  const inFile = chapters.filter((c) => c.href !== null && normalizeHref(c.href) === here);
  const at = inFile.findLastIndex((c) => c.startProgression <= progression + 0.001);
  const chapter = inFile[at];
  if (!chapter) return null;
  const end = inFile[at + 1]?.startProgression ?? 1;
  const span = end - chapter.startProgression;
  const through = span > 0 ? (progression - chapter.startProgression) / span : 0;
  return { chapter, through: Math.min(1, Math.max(0, through)) };
}
