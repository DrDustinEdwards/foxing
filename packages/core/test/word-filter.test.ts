import { describe, expect, it } from "vitest";
import { assertAllowed, isAllowed } from "../src/domain/word-filter";

describe("word filter", () => {
  it("refuses a listed word however it is cased, accented, pluralized or disguised", () => {
    for (const text of [
      "kys",
      "KYS!",
      "so, kys?",
      "kys123",
      "Gangbangs",
      "gang bangs",
      "g4ngb4ng",
      "g@ngb@ng",
      "gángbang",
      "gangbang5",
      "g4ngb4ng$",
      "k\u0443s",
      "gang\u200bbang",
      "just kill\n yourself, ok",
      "Go and kill -- yourselves",
    ])
      expect(isAllowed(text), text).toBe(false);
  });

  it("allows ordinary writing, what characters in books say, and words that only contain a listed one", () => {
    for (const text of [
      null,
      "",
      "Ahab would kill the whale himself.",
      "'I will kill you,' says Macbeth.",
      "The skyscraper; the cocktail; Scunthorpe; a pikestaff",
      "keys, kysely, skys",
      "Chapter 3 at 7pm",
      "Kike Garcia",
      "\u043a\u0443\u0455",
      "page 55, line 33",
    ])
      expect(isAllowed(text), String(text)).toBe(true);
  });

  it("assertAllowed throws a 422 that says why", () => {
    expect(() => assertAllowed("fine", null, undefined)).not.toThrow();
    expect(() => assertAllowed("fine", "kys")).toThrow(
      expect.objectContaining({ code: "not_allowed", status: 422 }),
    );
  });
});
