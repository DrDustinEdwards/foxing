import { expect, test } from "vitest";
import { sentence, shortCount } from "../lib/words";

test("a tile's count is whole under a thousand and short over it", () => {
  expect(shortCount(0)).toBe("0");
  expect(shortCount(999)).toBe("999");
  expect(shortCount(1000)).toBe("1K");
  expect(shortCount(1250)).toBe("1.2K");
  expect(shortCount(12_900)).toBe("12K");
  expect(shortCount(999_999)).toBe("999K");
  expect(shortCount(3_400_000)).toBe("3.4M");
});

test("words that start a sentence get a capital", () => {
  expect(sentence("about 4 hours")).toBe("About 4 hours");
  expect(sentence("11 minutes")).toBe("11 minutes");
});
