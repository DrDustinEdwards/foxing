// dictionary_words: read by the lookup only. The rows come from scripts/dictionary.
import type { DictionaryEntry } from "@foxing/types";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db";
import {
  baseWords,
  dictionaryEntry,
  lookupCandidates,
  type StoredSense,
} from "../domain/dictionary";
import { dictionaryWords } from "../schema";

/** The stored rows for these exact spellings, by word. One read by primary key however many are asked for. */
export async function findWords(
  db: Db,
  language: string,
  words: string[],
): Promise<Map<string, StoredSense[]>> {
  if (!words.length) return new Map();
  const rows = await db
    .select({ word: dictionaryWords.word, senses: dictionaryWords.senses })
    .from(dictionaryWords)
    .where(and(eq(dictionaryWords.language, language), inArray(dictionaryWords.word, words)));
  return new Map(rows.map((r) => [r.word, r.senses]));
}

/**
 * The entry for whatever a reader selected, or null: the first spelling of it that the dictionary has, then the words
 * that one is a form of and the selection's other spellings ("But": but, then the surname). Two reads at most.
 */
export async function lookup(
  db: Db,
  language: string,
  selected: string,
): Promise<DictionaryEntry | null> {
  const candidates = lookupCandidates(selected);
  const found = await findWords(db, language, candidates);
  const [word, ...rest] = candidates.filter((c) => found.has(c));
  if (!word) return null;
  // Of the other spellings found, only the same word in other capitals belongs beside it, not "em" beside "'em".
  const others = rest.filter((c) => c.toLowerCase() === word.toLowerCase());
  const senses = found.get(word) ?? [];
  const bases = baseWords(senses).filter((b) => b !== word && !others.includes(b));
  const baseRows = await findWords(db, language, bases);
  const related = [
    ...bases.map((b) => ({ word: b, senses: baseRows.get(b) ?? [] })),
    ...others.map((o) => ({ word: o, senses: found.get(o) ?? [] })),
  ];
  return dictionaryEntry(language, word, senses, related);
}
