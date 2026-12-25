import { schema } from "@foxing/core";
import type { DictionaryEntry } from "@foxing/types";
import { beforeAll, describe, expect, it } from "vitest";
import { callApi, testApi, db } from "./test-api";

const lookup = async (word: string, user: string | undefined = "reader", query = "") => {
  const res = await callApi(testApi(), `/dictionary/${encodeURIComponent(word)}${query}`, { user });
  return { res, entry: ((await res.json()) as { entry: DictionaryEntry | null }).entry };
};

describe("GET /dictionary/:word", () => {
  beforeAll(async () => {
    await db().delete(schema.dictionaryWords);
    await db()
      .insert(schema.dictionaryWords)
      .values([
        {
          language: "en",
          word: "fox",
          senses: [["noun", "A red or silver carnivore.", "The fox ran."]],
        },
        {
          language: "en",
          word: "foxes",
          senses: [
            ["noun", "plural of fox", null, "fox"],
            ["verb", "third-person singular of fox", null, "fox"],
          ],
        },
        { language: "en", word: "Polish", senses: [["adjective", "Of Poland.", null]] },
        { language: "en", word: "em", senses: [["noun", "A unit of type.", null]] },
        { language: "en", word: "'em", senses: [["pronoun", "them", null]] },
        { language: "en", word: "e.g.", senses: [["adverb", "for example", null]] },
        {
          language: "en",
          word: "seraphim",
          senses: [
            ["noun", "plural of seraph", null, "seraph"],
            ["noun", "plural of saraph", null, "saraph"],
          ],
        },
        { language: "en", word: "seraph", senses: [["noun", "An angel.", null]] },
        { language: "en", word: "saraph", senses: [["noun", "A fiery serpent.", null]] },
        { language: "en", word: "polish", senses: [["verb", "To make shiny.", null]] },
        { language: "fr", word: "renard", senses: [["noun", "fox", null]] },
      ]);
  });

  it("answers a reader who is not signed in", async () => {
    const res = await callApi(testApi(), "/dictionary/fox");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { entry: DictionaryEntry }).entry.word).toBe("fox");
  });

  it("answers a word with its senses and Wiktionary's credit, cached in the browser only", async () => {
    const { res, entry } = await lookup("fox");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, max-age=86400");
    expect(entry).toEqual({
      word: "fox",
      language: "en",
      senses: [
        { partOfSpeech: "noun", definition: "A red or silver carnivore.", example: "The fox ran." },
      ],
      related: [],
      credit: {
        source: "Wiktionary",
        license: "CC BY-SA 4.0",
        licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
        url: "https://en.wiktionary.org/wiki/fox",
      },
    });
  });

  it("follows an inflected word to its base", async () => {
    const { entry } = await lookup("foxes");
    expect(entry?.senses.map((s) => s.definition)).toEqual([
      "plural of fox",
      "third-person singular of fox",
    ]);
    expect(entry?.related).toEqual([
      {
        word: "fox",
        url: "https://en.wiktionary.org/wiki/fox",
        senses: [
          {
            partOfSpeech: "noun",
            definition: "A red or silver carnivore.",
            example: "The fox ran.",
          },
        ],
      },
    ]);
  });

  it("reads the selection as printed: punctuation, possessives and capitals", async () => {
    expect((await lookup("“Foxes,”")).entry?.word).toBe("foxes");
    expect((await lookup("fox’s")).entry?.word).toBe("fox");
    expect((await lookup("‘em")).entry?.word).toBe("'em");
    expect((await lookup("‘em")).entry?.related).toEqual([]);
    expect((await lookup("e.g.")).entry?.word).toBe("e.g.");
  });

  it("answers a capitalized word in lower case first, with the capitalized entry beside it", async () => {
    const { entry } = await lookup("Polish");
    expect(entry?.word).toBe("polish");
    expect(entry?.related.map((r) => r.word)).toEqual(["Polish"]);
    expect((await lookup("polish")).entry?.related).toEqual([]);
  });

  it("lists the words an entry points to in the entry's own order", async () => {
    const { entry } = await lookup("seraphim");
    expect(entry?.related.map((r) => r.word)).toEqual(["seraph", "saraph"]);
  });

  it("answers null for a word it does not have, in the language asked", async () => {
    const missing = await lookup("zzyzx");
    expect(missing.entry).toBeNull();
    expect(missing.res.headers.get("cache-control")).toBe("private, no-store");
    expect((await lookup("…")).entry).toBeNull();
    expect((await lookup("renard")).entry).toBeNull();
    expect((await lookup("renard", "reader", "?language=fr")).entry?.word).toBe("renard");
    expect((await lookup("fox", "reader", "?language=<script>")).entry?.word).toBe("fox");
  });
});
