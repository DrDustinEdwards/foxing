import { expect, test, vi } from "vitest";
import {
  chapterWordsPerPage,
  closestPosition,
  decodeLocator,
  encodeLocator,
  isOneWord,
  samePassage,
  sentenceAt,
  splitSentences,
  tocFromLinks,
  toSoftTint,
} from "../components/reader/readium-helpers";

vi.mock("@/lib/chapter-start", () => import("../lib/chapter-start"));
vi.mock("@/lib/epub-content", () => ({
  getChapterText: async () => "one two three four five six",
}));

const at = (href: string, totalProgression: number) => ({
  href,
  type: "application/xhtml+xml",
  locations: { totalProgression },
});

test("sentences: every line is read, whatever ends it", () => {
  expect(
    splitSentences("Chapter One\nMr. Fox ran. “Did he?” She did\n\nThe rose is red\n"),
  ).toEqual(["Chapter One", "Mr. Fox ran.", "“Did he?”", "She did", "The rose is red"]);
  expect(splitSentences("“Stop.” He stopped at 3.5 miles.")).toEqual([
    "“Stop.”",
    "He stopped at 3.5 miles.",
  ]);
  expect(splitSentences("")).toEqual([]);
});

test("the sentence on the page is the one that far into the chapter", () => {
  const sentences = ["aaaaa", "bbbbb", "cccccccccc"];
  expect([0, 0.3, 0.6, 1].map((p) => sentenceAt(sentences, p))).toEqual([0, 1, 2, 2]);
  expect(sentenceAt([], 0.5)).toBe(0);
});

test("a soft tint puts the opacity first, as Readium reads it", () => {
  expect(toSoftTint("#9E9E9E")).toBe("#339E9E9E");
});

test("the contents keep the chapters inside each part", () => {
  const toc = tocFromLinks([
    { href: "p1.xhtml", title: "Part One", children: [{ href: "c1.xhtml#a", title: "One" }] },
    { href: "p2.xhtml", title: "Part Two" },
  ]);
  expect(toc.map((t) => [t.label, t.depth])).toEqual([
    ["Part One", 0],
    ["One", 1],
    ["Part Two", 0],
  ]);
  expect(decodeLocator(toc[1]!.spot)?.href).toBe("c1.xhtml#a");
});

test("a string that holds no place decodes to nothing", () => {
  expect(decodeLocator("epubcfi(/6/4)")).toBeUndefined();
  expect(decodeLocator('{"title":"x"}')).toBeUndefined();
  expect(decodeLocator(null)).toBeUndefined();
});

test("a line the chapter repeats is another passage; the same words at another text size are not", () => {
  const note = (progression: number, before?: string) =>
    encodeLocator({
      href: "OEBPS/c1.xhtml",
      type: "application/xhtml+xml",
      locations: { progression },
      text: { highlight: "said the fox", before },
    });
  expect(samePassage(note(0.1, "No, "), note(0.12, "No, "))).toBe(true);
  expect(samePassage(note(0.1, "No, "), note(0.1, "Yes, "))).toBe(false);
  expect(samePassage(note(0.1), note(0.15, "No, "))).toBe(true);
  expect(samePassage(note(0.1), note(0.4, "No, "))).toBe(false);
});

test("a jump lands on the nearest position", () => {
  expect(closestPosition([], 0.5)).toBeNull();
  expect(closestPosition([at("a", 0), at("b", 0.5), at("c", 0.9)], 0.6)?.href).toBe("b");
});

test("a page's words are unknown until the chapter's positions are", async () => {
  expect(await chapterWordsPerPage("k", "a", [])).toBe(0);
  expect(await chapterWordsPerPage("k", "a", [at("a", 0), at("a", 0.1), at("b", 0.2)])).toBe(3);
});

test("a sentence longer than a voice takes comes in pieces cut between words, with none of it left out", () => {
  const long = "one two three four five six seven.";
  expect(splitSentences(`Short. ${long}`, 12)).toEqual([
    "Short.",
    "one two",
    "three four",
    "five six",
    "seven.",
  ]);
  expect(splitSentences(long)).toEqual([long]);
});

test.each([
  ["foxing", true],
  ["a passage of words", false],
  ["読書", true],
  ["吾輩は猫である。名前はまだ無い。", false],
])("whether %s is one word", (text, word) => {
  expect(isOneWord(text)).toBe(word);
});
