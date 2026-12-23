import { describe, expect, it } from "vitest";
import { APPS, ROWS, SOURCES } from "../app/lib/compare";

describe("the compare table", () => {
  it("has a cell for every app and a source for every company it makes a claim about", () => {
    for (const row of ROWS) {
      expect(row.cells).toHaveLength(APPS.length);
      const claimed = APPS.filter((app, i) => app !== "Foxing" && row.cells[i] !== null);
      expect(
        claimed.filter((app) => !SOURCES.some((s) => s.app === app && s.links.length)),
      ).toEqual([]);
    }
  });
});
