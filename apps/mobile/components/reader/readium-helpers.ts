import type { ReaderSettings, TocItem } from "@/components/reader/reader-types";
import { normalizeHref } from "@/lib/chapter-start";
import { getChapterText } from "@/lib/epub-content";
import type { Link, Locator, Preferences } from "react-native-readium";

/** A color at a fifth of its strength, as Readium reads eight digits: the opacity first. */
export const toSoftTint = (hex: string): string => hex.replace(/^#([0-9a-f]{6})$/i, "#33$1");

// A full stop after one of these does not end a sentence.
const SENTENCE =
  /.+?(?:(?<!\b(?:Mr|Mrs|Ms|Dr|St|Prof|Rev|Hon|Col|Gen|Capt|Lt|Sgt|vs|[A-HJ-Z]))[.!?…]["'”’)\]]*(?=\s|$)|$)/g;

/** A sentence in pieces of at most `longest` characters, cut between words. */
const pieces = (sentence: string, longest: number): string[] => {
  if (sentence.length <= longest) return [sentence];
  const space = sentence.lastIndexOf(" ", longest);
  const cut = space > 0 ? space : longest;
  return [sentence.slice(0, cut), ...pieces(sentence.slice(cut).trim(), longest)];
};

/**
 * The sentences of a chapter's text, whose paragraphs, headings and lines of verse are each on a line of their own. One longer
 * than `longest` (the most a voice takes at once) comes in pieces, so none of it is left unread.
 */
export const splitSentences = (text: string, longest = Infinity): string[] =>
  text
    .split("\n")
    .flatMap((line) => line.match(SENTENCE) ?? [])
    .map((sentence) => sentence.trim())
    .filter(Boolean)
    .flatMap((sentence) => pieces(sentence, longest));

// Kana, Han, Thai, Lao, Burmese, and Khmer: written with no space between words.
const UNSPACED = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff]/;

/** Whether what was selected is one word, for the dictionary, or a passage. Without spaces to go by, more than a few characters is a passage. */
export const isOneWord = (text: string): boolean =>
  !/\s/.test(text) && text.length <= (UNSPACED.test(text) ? 4 : 50);

/** Which sentence is this far into the text, from 0 to 1. */
export function sentenceAt(sentences: string[], progression: number): number {
  const target = progression * sentences.reduce((sum, s) => sum + s.length, 0);
  let read = 0;
  const at = sentences.findIndex((s) => (read += s.length) > target);
  // The very end of a chapter is its last sentence, not its first.
  return at < 0 ? Math.max(0, sentences.length - 1) : at;
}

export function settingsToReadiumPreferences(s: ReaderSettings): Preferences {
  return {
    theme: { default: "light", sepia: "sepia", dark: "dark", oled: "dark" }[
      s.canvasTheme
    ] as Preferences["theme"],
    backgroundColor: s.theme.background,
    textColor: s.theme.text,
    fontSize: Math.max(0.5, Math.min(2.0, s.fontSize / 16)),
  };
}

/** Readium's Locator, which is stored whole; the server keeps it as it came. */
type Place = Locator & Record<string, unknown>;

/** The place a spot (a place written as a string) holds; undefined for one that holds none. */
export function decodeLocator(spot: string | null | undefined): Place | undefined {
  try {
    const parsed = JSON.parse(spot ?? "null") as Place | null;
    return typeof parsed?.href === "string" ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export const encodeLocator = (locator: object): string => JSON.stringify(locator);

/** Whether two places are in one file of the book, however each writes its name. */
export const sameFile = (a: string, b: string) => normalizeHref(a) === normalizeHref(b);

/**
 * Whether two notes are on the same words of the same chapter. The words before tell a line the chapter repeats from its other places;
 * how far in the page was counts only without them, and roughly, since it moves with the size of the text.
 */
export function samePassage(a: string, b: string): boolean {
  const [one, other] = [decodeLocator(a), decodeLocator(b)];
  if (!one || !other || !sameFile(one.href, other.href)) return false;
  if (one.text?.highlight !== other.text?.highlight) return false;
  const [before, prior] = [one, other].map((l) => (l.text?.before ?? "").replace(/\s+/g, " "));
  const shared = Math.min(before!.length, prior!.length, 40);
  if (shared > 0) return before!.slice(-shared) === prior!.slice(-shared);
  // With no words before to tell them apart, places far from each other in the chapter are not one line.
  const [here, there] = [one, other].map((l) => l.locations?.progression);
  return here === undefined || there === undefined || Math.abs(here - there) < 0.1;
}

/** The contents as one list, each entry after the one it sits under. */
export const tocFromLinks = (links: Link[], depth = 0): TocItem[] =>
  links.flatMap(({ href, title, type, children }) => [
    ...(href
      ? [
          {
            label: title || href,
            depth,
            spot: encodeLocator({ href, type: type ?? "application/xhtml+xml", title }),
          },
        ]
      : []),
    ...tocFromLinks(children ?? [], depth + 1),
  ]);

/** The reading position nearest a 0..1 fraction of the book, or null when there are none. */
export function closestPosition(positions: Locator[], fraction: number): Locator | null {
  const away = (p: Locator) => Math.abs((p.locations?.totalProgression ?? 0) - fraction);
  return positions.reduce<Locator | null>(
    (best, p) => (best && away(best) <= away(p) ? best : p),
    null,
  );
}

/** Words on one page of a chapter: its word count over the number of reading positions inside it; 0 when unknown. */
export async function chapterWordsPerPage(
  bookKey: string,
  href: string,
  positions: Locator[],
): Promise<number> {
  const pages = positions.filter((p) => sameFile(p.href, href)).length;
  if (pages === 0) return 0;
  try {
    const text = await getChapterText(bookKey, href);
    return Math.round(text.split(/\s+/).filter(Boolean).length / pages);
  } catch {
    return 0;
  }
}
