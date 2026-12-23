import { describe, expect, it } from "vitest";
import { splitByPages } from "../src/lead";

describe("a print book split by pages", () => {
  it("names each part for its pages, leaves none out and none twice", () => {
    expect(splitByPages(300, 5)).toEqual([
      "Pages 1 to 60",
      "Pages 61 to 120",
      "Pages 121 to 180",
      "Pages 181 to 240",
      "Pages 241 to 300",
    ]);
    expect(splitByPages(10, 3)).toEqual(["Pages 1 to 3", "Pages 4 to 6", "Pages 7 to 10"]);
    expect(splitByPages(2, 2)).toEqual(["Page 1", "Page 2"]);
    expect(splitByPages(3, 5)).toEqual([]);
    expect(splitByPages(Number.NaN, 2)).toEqual([]);
    expect(splitByPages(100, 0)).toEqual([]);
  });
});
