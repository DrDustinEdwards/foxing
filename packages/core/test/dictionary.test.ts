import { describe, expect, it } from "vitest";
import {
  baseWords,
  dictionaryEntry,
  lookupCandidates,
  mergeSenses,
  sensesFromWiktextract,
  type StoredSense,
} from "../src/domain/dictionary";

describe("sensesFromWiktextract", () => {
  it("keeps the labeled gloss, an editor's example and the word a form points to", () => {
    const senses = sensesFromWiktextract({
      word: "shew",
      pos: "verb",
      senses: [
        {
          glosses: ["simple past of show"],
          raw_glosses: ["(East Anglia) simple past of show"],
          form_of: [{ word: "show" }],
          examples: [
            { text: "Quoted from a novel.", type: "quotation" },
            { text: "The signposts shew me the way.", type: "example" },
          ],
        },
        { glosses: ["Archaic spelling of show."], alt_of: [{ word: "show" }] },
      ],
    });
    expect(senses).toEqual([
      ["verb", "(East Anglia) simple past of show", "The signposts shew me the way.", "show"],
      ["verb", "Archaic spelling of show.", null, "show"],
    ]);
  });

  it("never keeps a quotation as the example", () => {
    const [sense] = sensesFromWiktextract({
      word: "dictionary",
      pos: "noun",
      senses: [
        { glosses: ["A reference work."], examples: [{ text: "Quoted.", type: "quotation" }] },
      ],
    });
    expect(sense).toEqual(["noun", "A reference work.", null]);
  });

  it("joins a sub-sense to its parent and drops misspellings, empty senses and letters", () => {
    expect(
      sensesFromWiktextract({
        word: "saw",
        pos: "noun",
        senses: [
          { glosses: ["A cutting tool.", "One with a toothed blade."] },
          { glosses: ["Misspelling of sew."], tags: ["misspelling"], alt_of: [{ word: "sew" }] },
          { glosses: [] },
        ],
      }),
    ).toEqual([["noun", "A cutting tool. One with a toothed blade.", null]]);
    expect(
      sensesFromWiktextract({ word: "a", pos: "character", senses: [{ glosses: ["A letter."] }] }),
    ).toEqual([]);
    expect(
      sensesFromWiktextract({
        word: "leaves",
        pos: "noun",
        senses: [{ glosses: ["Used before a noun", "The definite article."] }],
      }),
    ).toEqual([["noun", "Used before a noun: The definite article.", null]]);
  });

  it("cuts a very long definition", () => {
    const [sense] = sensesFromWiktextract({
      word: "x",
      pos: "noun",
      senses: [{ glosses: ["word ".repeat(200)] }],
    });
    expect(sense?.[1].length).toBeLessThanOrEqual(400);
    expect(sense?.[1].endsWith("…")).toBe(true);
    const [emoji] = sensesFromWiktextract({
      word: "x",
      pos: "noun",
      senses: [{ glosses: [`${"a".repeat(398)}😀 and more`] }],
    });
    expect(emoji?.[1]).toBe(`${"a".repeat(398)}…`);
  });
});

describe("mergeSenses", () => {
  it("keeps a repeated definition once and every part of speech of a long entry", () => {
    const verbs: StoredSense[] = Array.from({ length: 60 }, (_, i) => ["verb", `sense ${i}`, null]);
    const merged = mergeSenses([[["verb", "sense 0", null]], verbs, [["noun", "a set", null]]]);
    expect(merged).toHaveLength(61);
    expect(merged.at(-1)).toEqual(["noun", "a set", null]);
  });
});

describe("lookupCandidates", () => {
  it("tries lower case before a capital, so a sentence's first word is the word and not a surname", () => {
    expect(lookupCandidates("But")).toEqual(["but", "But"]);
    expect(lookupCandidates("polish")).toEqual(["polish"]);
    expect(lookupCandidates("LONDON")).toEqual(["london", "LONDON", "London"]);
  });

  it("trims the punctuation around a selection and drops a possessive", () => {
    expect(lookupCandidates(" “wherefore,” ")).toEqual(["wherefore"]);
    expect(lookupCandidates("fox’s")).toEqual(["fox's", "fox"]);
    expect(lookupCandidates("by  and\nby")).toEqual(["by and by"]);
  });

  it("keeps a word's own apostrophe and an abbreviation's period as spellings to try", () => {
    expect(lookupCandidates("‘em,")).toEqual(["'em", "em"]);
    expect(lookupCandidates("e.g.")).toEqual(["e.g", "e.g."]);
    expect(lookupCandidates("it.”")).toEqual(["it", "it."]);
  });

  it("reads soft hyphens, non-breaking hyphens and ligatures as the plain word", () => {
    expect(lookupCandidates("re\u00ADcall")).toEqual(["recall"]);
    expect(lookupCandidates("well\u2011known")).toEqual(["well-known"]);
    expect(lookupCandidates("\uFB01nd")).toEqual(["find"]);
  });

  it("is empty for what is not a word, without reading a very long text", () => {
    expect(lookupCandidates(" … ")).toEqual([]);
    expect(lookupCandidates("a".repeat(81))).toEqual([]);
    expect(lookupCandidates(`a${".".repeat(100_000)}a`)).toEqual([]);
  });
});

describe("dictionaryEntry", () => {
  const leaves: StoredSense[] = [
    ["noun", "plural of leaf", null, "leaf"],
    ["verb", "third-person singular of leave", null, "leave"],
  ];

  it("names each word an entry points to once", () => {
    expect(baseWords([...leaves, ["noun", "plural of leave", null, "leave"]])).toEqual([
      "leaf",
      "leave",
    ]);
  });

  it("gives the related words' own senses, not their pointers, each with its own Wiktionary page", () => {
    const entry = dictionaryEntry("en", "leaves", leaves, [
      { word: "leaf", senses: [["noun", "The flat green part of a plant.", "An oak leaf."]] },
      { word: "leave", senses: [["verb", "Obsolete form of lief.", null, "lief"]] },
    ]);
    expect(entry.senses[0]).toEqual({
      partOfSpeech: "noun",
      definition: "plural of leaf",
      example: null,
    });
    expect(entry.related).toEqual([
      {
        word: "leaf",
        url: "https://en.wiktionary.org/wiki/leaf",
        senses: [
          {
            partOfSpeech: "noun",
            definition: "The flat green part of a plant.",
            example: "An oak leaf.",
          },
        ],
      },
    ]);
    expect(entry.credit).toEqual({
      source: "Wiktionary",
      license: "CC BY-SA 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
      url: "https://en.wiktionary.org/wiki/leaves",
    });
    expect(dictionaryEntry("en", "by and by", [], []).credit.url).toBe(
      "https://en.wiktionary.org/wiki/by_and_by",
    );
  });
});
