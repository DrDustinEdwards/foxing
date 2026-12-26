import { describe, expect, it } from "vitest";
import { csvRows, readingNames } from "../src/domain/gutenberg";

async function rows(...pieces: string[]) {
  const out: string[][] = [];
  for await (const row of csvRows(
    (async function* () {
      yield* pieces;
    })(),
  ))
    out.push(row);
  return out;
}

describe("csvRows", () => {
  it("reads plain rows, with or without a last line break", async () => {
    expect(await rows("a,b,c\r\n1,,3\n")).toEqual([
      ["a", "b", "c"],
      ["1", "", "3"],
    ]);
    expect(await rows("a,b\n1,2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("keeps commas, line breaks and doubled quotes inside a quoted field", async () => {
    expect(await rows('7,"Poems\r\nSecond series","He said ""no"", twice",x\n8,"",y\n')).toEqual([
      ["7", "Poems\r\nSecond series", 'He said "no", twice', "x"],
      ["8", "", "y"],
    ]);
  });

  it("reads the same rows however the text is cut into pieces", async () => {
    const text =
      '1,"A ""quoted"" title\nwith a second line","Norris, Frank"\n2,plain,"ends ""so"""\n';
    const whole = await rows(text);
    expect(whole).toEqual([
      ["1", 'A "quoted" title\nwith a second line', "Norris, Frank"],
      ["2", "plain", 'ends "so"'],
    ]);
    for (let cut = 1; cut < text.length; cut++)
      expect(await rows(text.slice(0, cut), text.slice(cut))).toEqual(whole);
    expect(await rows(...text.split(""))).toEqual(whole);
  });
});

describe("readingNames", () => {
  it.each([
    ["Norris, Frank, 1870-1902", "Frank Norris"],
    ["Montgomery, L. M. (Lucy Maud), 1874-1942", "L. M. Montgomery"],
    ["Tolstoy, Leo, graf, 1828-1910", "Leo Tolstoy"],
    ["Orczy, Emmuska Orczy, Baroness, 1865-1947", "Emmuska Orczy"],
    ["Homer, 751? BCE-651? BCE", "Homer"],
    ["Martorell, Joanot, -1468", "Joanot Martorell"],
    ["Various", "Various"],
    ["", ""],
    [
      "Twain, Mark, 1835-1910; Warner, Charles Dudley, 1829-1900",
      "Mark Twain, Charles Dudley Warner",
    ],
    ["Aesop, 621? BCE-565? BCE; Townsend, George Fyler, 1814-1900 [Translator]", "Aesop"],
    [
      "Jacobs, Joseph, 1854-1916 [Editor]; Batten, John D. [Illustrator]",
      "Joseph Jacobs, John D. Batten",
    ],
  ])("%s is read as %s", (feed, said) => {
    expect(readingNames(feed)).toBe(said);
  });
});
