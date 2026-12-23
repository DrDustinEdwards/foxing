// The word filter (config/word-filter.ts) for everything a reader writes where others can read it. One seam: each write
// path calls assertAllowed with the text it is about to share, and the refusal says why.
import { BLOCKED } from "../config/word-filter";
import { DomainError } from "./errors";

const NOT_ALLOWED_MESSAGE =
  "This has words Foxing does not allow. See foxing.app/terms#what-is-not-allowed";

const STAND_INS: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
  "!": "i",
};
const letters = (run: string) => run.replace(/./gu, (c) => STAND_INS[c] ?? c);

/** Letters of other alphabets that look like ours, read as ours only in a word that also has some of ours: a whole word of Greek or Russian is left alone. */
const LOOK_ALIKES: Record<string, string> = {
  а: "a",
  е: "e",
  о: "o",
  р: "p",
  с: "c",
  у: "y",
  х: "x",
  к: "k",
  м: "m",
  т: "t",
  і: "i",
  ѕ: "s",
  ј: "j",
  α: "a",
  ε: "e",
  ι: "i",
  κ: "k",
  ν: "v",
  ο: "o",
  ρ: "p",
  τ: "t",
  υ: "u",
};
const parts = new Set(BLOCKED.flatMap((entry) => entry.split(" ")));
/** "gangbangs" to "gangbang": a plural of a listed word, unless the word is listed as it is. */
const singular = (word: string) =>
  !parts.has(word) && word.endsWith("s") && parts.has(word.slice(0, -1)) ? word.slice(0, -1) : word;

/**
 * Lower-case singular words, joined and edged by single spaces: accents and invisible characters removed, and digits and symbols
 * before a letter read as the letters they stand in for; with `ends`, those that end a word too, a final "!" apart.
 */
function plain(text: string, ends: boolean): string {
  const line = text
    .normalize("NFKD")
    .replace(/[\p{M}\p{Cf}]/gu, "")
    .toLowerCase()
    .replace(/\p{L}+/gu, (word) =>
      /[a-z]/.test(word) ? word.replace(/[^a-z]/gu, (c) => LOOK_ALIKES[c] ?? c) : word,
    )
    .replace(/[013457@$!]+(?=\p{L})/gu, letters)
    .replace(ends ? /(?<=\p{L})[013457@$!]*[013457@$]/gu : /$^/g, letters)
    .replace(/[^a-z]+/g, " ")
    .trim();
  return ` ${line.split(" ").map(singular).join(" ")} `;
}

export function isAllowed(text: string | null | undefined): boolean {
  if (!text) return true;
  // "kys123" is the word with digits after it; "a55" is a word that ends in them. Both readings are checked.
  const lines = [plain(text, false), plain(text, true)];
  return !BLOCKED.some((entry) => lines.some((line) => line.includes(` ${entry} `)));
}

/** Refuses the write when any of the texts has a blocked word. */
export function assertAllowed(...texts: (string | null | undefined)[]): void {
  if (!texts.every(isAllowed)) throw new DomainError("not_allowed", NOT_ALLOWED_MESSAGE, 422);
}
