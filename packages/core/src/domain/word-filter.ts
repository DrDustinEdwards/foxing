// The word filter (config/word-filter.ts) for everything a reader writes where others can read it. One seam: each write
// path calls assertAllowed with the text it is about to share, and the refusal says why.
import { BLOCKED } from "../config/word-filter";
import { DomainError } from "./errors";

export const NOT_ALLOWED_MESSAGE =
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
const parts = new Set(BLOCKED.flatMap((entry) => entry.split(" ")));
/** "gangbangs" to "gangbang": a plural of a listed word, unless the word is listed as it is. */
const singular = (word: string) =>
  !parts.has(word) && word.endsWith("s") && parts.has(word.slice(0, -1)) ? word.slice(0, -1) : word;

/**
 * Lower-case singular words, joined and edged by single spaces: accents and invisible characters removed, and a digit
 * or symbol before a letter read as the letter it stands in for.
 */
function plain(text: string): string {
  const line = text
    .normalize("NFKD")
    .replace(/[\p{M}\p{Cf}]/gu, "")
    .toLowerCase()
    .replace(/[013457@$!](?=\p{L})/gu, (c) => STAND_INS[c] ?? c)
    .replace(/[^a-z]+/g, " ")
    .trim();
  return ` ${line.split(" ").map(singular).join(" ")} `;
}

export function isAllowed(text: string | null | undefined): boolean {
  if (!text) return true;
  const line = plain(text);
  return !BLOCKED.some((entry) => line.includes(` ${entry} `));
}

/** Refuses the write when any of the texts has a blocked word. */
export function assertAllowed(...texts: (string | null | undefined)[]): void {
  if (!texts.every(isAllowed)) throw new DomainError("not_allowed", NOT_ALLOWED_MESSAGE, 422);
}
