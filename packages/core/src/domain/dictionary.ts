// The free dictionary: Wiktionary's English entries, as kaikki.org's Wiktextract file gives them, cut down to what a
// reader's lookup shows. Dependency-free: the loader (scripts/dictionary) runs this file under plain Node.
// Wiktionary's text is CC BY-SA 4.0 (en.wiktionary.org/wiki/Wiktionary:Copyrights): every answer carries the credit and
// a link to the word's own page, and the definitions are shortened, which the reader's panel says.
import type { DictionaryEntry } from "@foxing/types";

/** One sense as stored in dictionary_words.senses: short on purpose, there are 1.8 million of them. `of` is the word this one is a form or spelling of. */
export type StoredSense = [
  partOfSpeech: string,
  definition: string,
  example: string | null,
  of?: string,
];

/** The fields read from one line of the Wiktextract file (one word in one part of speech). */
export interface WiktextractEntry {
  word?: string;
  pos?: string;
  senses?: {
    glosses?: string[];
    raw_glosses?: string[];
    tags?: string[];
    examples?: { text?: string; type?: string }[];
    form_of?: { word?: string }[];
    alt_of?: { word?: string }[];
  }[];
}

export const DICTIONARY_LANGUAGE = "en";
export const MAX_WORD_LENGTH = 80;
// Long entries are kept whole ("set" has 150 senses in five parts of speech); the cap only bounds a row.
const MAX_SENSES = 250;
const MAX_DEFINITION = 400;
const MAX_EXAMPLE = 200;

// Wiktextract's part-of-speech codes as a reader would say them. A code not listed is not a word a reader taps
// (letters, symbols, punctuation, affixes), so its entries are left out.
const PARTS_OF_SPEECH: Record<string, string> = {
  noun: "noun",
  verb: "verb",
  name: "proper noun",
  adj: "adjective",
  adv: "adverb",
  pron: "pronoun",
  prep: "preposition",
  conj: "conjunction",
  det: "determiner",
  article: "article",
  intj: "interjection",
  num: "numeral",
  particle: "particle",
  postp: "postposition",
  contraction: "contraction",
  phrase: "phrase",
  prep_phrase: "phrase",
  adv_phrase: "phrase",
  proverb: "proverb",
};

// Cut between characters, never inside one (an emoji is two code units).
const clip = (text: string, max: number) =>
  text.length > max
    ? `${text
        .slice(0, max - 1)
        .replace(/[\uD800-\uDBFF]$/, "")
        .trimEnd()}…`
    : text;

/**
 * The senses of one Wiktextract line. Misspellings are dropped (a reader of a printed book wants the word, not a
 * typing slip), and only an editor's own usage example is kept: a quotation from a published work can be in Wiktionary
 * under fair use, which the license does not pass on.
 */
export function sensesFromWiktextract(entry: WiktextractEntry): StoredSense[] {
  const partOfSpeech = PARTS_OF_SPEECH[entry.pos ?? ""];
  if (!partOfSpeech) return [];
  const out: StoredSense[] = [];
  for (const sense of entry.senses ?? []) {
    if (sense.tags?.includes("misspelling")) continue;
    // A sub-sense lists its parent's gloss first; the labels ("archaic", "nautical") are only in raw_glosses.
    const glosses = sense.raw_glosses?.length ? sense.raw_glosses : sense.glosses;
    const definition = (glosses ?? [])
      .map((g, i, all) => (i < all.length - 1 && !/[.:;!?]$/.test(g.trim()) ? `${g.trim()}:` : g))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (!definition) continue;
    const example = sense.examples?.find((e) => e.type === "example" && e.text?.trim())?.text;
    const of = (sense.form_of?.[0] ?? sense.alt_of?.[0])?.word?.trim();
    const stored: StoredSense = [
      partOfSpeech,
      clip(definition, MAX_DEFINITION),
      example ? clip(example.replace(/\s+/g, " ").trim(), MAX_EXAMPLE) : null,
    ];
    if (of && of !== entry.word) stored.push(of);
    out.push(stored);
  }
  return out;
}

/** A word's lines joined into its one row: the same definition twice is kept once, and a very long entry is cut. */
export function mergeSenses(lines: StoredSense[][]): StoredSense[] {
  const seen = new Set<string>();
  const out: StoredSense[] = [];
  for (const sense of lines.flat()) {
    const key = `${sense[0]}\n${sense[1]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(sense);
    if (out.length === MAX_SENSES) break;
  }
  return out;
}

/** Longer than any selection that could be a dictionary word; checked before any other work on the text. */
const MAX_SELECTION_LENGTH = 200;
const EDGE_PUNCTUATION = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;
const EDGE_PUNCTUATION_BUT_APOSTROPHES = /^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu;

/** True when a selection has something to look up: a letter or a digit, in a text short enough to be a word. */
function isLookupText(raw: string): boolean {
  return raw.length <= MAX_SELECTION_LENGTH && /[\p{L}\p{N}]/u.test(raw);
}

/**
 * The spellings to look for, best first, for whatever the reader selected. A word with a capital is tried in lower case
 * first: at the start of a sentence "But" is the conjunction, not the surname, and the lookup shows the capitalized
 * entry beside it. An apostrophe at the edge may be the word's own ("'em", "o'"), so that spelling comes before the bare
 * one, and a final period may be an abbreviation's ("e.g."), which is tried last. Empty when the selection is not a word.
 */
export function lookupCandidates(raw: string): string[] {
  if (!isLookupText(raw)) return [];
  const text = raw
    .normalize("NFKC")
    .replace(/[\u00AD\u200B\u2060]/g, "")
    .replace(/[\u2010\u2011]/g, "-")
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .replace(/\s+/g, " ");
  const word = text.replace(EDGE_PUNCTUATION, "");
  if (!word || word.length > MAX_WORD_LENGTH) return [];
  const spellings = [
    text.replace(EDGE_PUNCTUATION_BUT_APOSTROPHES, ""),
    word,
    word.replace(/'s?$/i, ""),
  ];
  if (text.replace(/[^\p{L}\p{N}.]+$/u, "").endsWith(`${word}.`)) spellings.push(`${word}.`);
  const out = new Set<string>();
  for (const s of spellings) {
    if (!s) continue;
    const lower = s.toLowerCase();
    out.add(lower);
    out.add(s);
    // A heading in capitals may be a name: "LONDON".
    if (s.length > 1 && s !== lower && s === s.toUpperCase()) out.add(s.charAt(0) + lower.slice(1));
  }
  return [...out];
}

/** The words a stored entry points to ("foxes" to "fox", "shew" to "show"), in order, each once. */
export function baseWords(senses: StoredSense[], limit = 3): string[] {
  const out = new Set<string>();
  for (const sense of senses) if (sense[3]) out.add(sense[3]);
  return [...out].slice(0, limit);
}

const publicSenses = (senses: StoredSense[]): DictionaryEntry["senses"] =>
  senses.map(([partOfSpeech, definition, example]) => ({ partOfSpeech, definition, example }));

const wiktionaryUrl = (language: string, word: string) =>
  `https://${language}.wiktionary.org/wiki/${encodeURIComponent(word.replaceAll(" ", "_"))}`;

/**
 * The answer for a found word. `related` are the stored rows shown with it, in order: the words it points to and the
 * selection's other spelling. Their own pointers are not followed, and each carries the link to its own page.
 */
export function dictionaryEntry(
  language: string,
  word: string,
  senses: StoredSense[],
  related: { word: string; senses: StoredSense[] }[],
): DictionaryEntry {
  return {
    word,
    language,
    senses: publicSenses(senses),
    related: related
      .map((r) => ({
        word: r.word,
        url: wiktionaryUrl(language, r.word),
        senses: publicSenses(r.senses.filter((s) => !s[3])),
      }))
      .filter((r) => r.senses.length > 0),
    credit: {
      source: "Wiktionary",
      license: "CC BY-SA 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
      url: wiktionaryUrl(language, word),
    },
  };
}
