import { describe, expect, it } from "vitest";
import {
  enrichSelectionLocator,
  type Locator,
  onPage,
  openingPlace,
  samePosition,
} from "../app/lib/reader/locator";
import {
  DEFAULT_SETTINGS,
  FONT_SIZE_RANGE,
  LINE_HEIGHT_RANGE,
  toEpubPreferences,
} from "../app/lib/reader/settings";

describe("enrichSelectionLocator", () => {
  const base: Locator = {
    href: "epub/text/chapter-5.xhtml",
    type: "application/xhtml+xml",
    locations: { fragments: [] },
    text: { highlight: "the sea" },
  };

  it("keeps before/after context and cssSelector so duplicate phrases re-anchor", () => {
    const out = enrichSelectionLocator(
      base,
      { before: "sailed upon ", after: " that day", cssSelector: "#c5 > p:nth-child(3)" },
      undefined,
    );
    expect(out.text?.before).toBe("sailed upon ");
    expect(out.text?.after).toBe(" that day");
    expect(out.text?.highlight).toBe("the sea"); // preserved
    expect(out.locations?.cssSelector).toBe("#c5 > p:nth-child(3)");
    expect(out.href).toBe(base.href);
    expect(out.type).toBe(base.type);
  });

  it("merges the current reading position's locations", () => {
    const out = enrichSelectionLocator(
      base,
      { before: "x", after: "y" },
      {
        progression: 0.4,
        position: 9,
        totalProgression: 0.27,
      },
    );
    expect(out.locations?.progression).toBe(0.4);
    expect(out.locations?.position).toBe(9);
    expect(out.locations?.totalProgression).toBe(0.27);
    // the selection's own locations still win over position defaults
    expect(out.locations?.fragments).toEqual([]);
  });

  it("omits before/after when no context is available (no crash)", () => {
    const out = enrichSelectionLocator(base, {}, undefined);
    expect(out.text?.highlight).toBe("the sea");
    expect(out.text?.before).toBeUndefined();
  });
});

describe("which page a place is on", () => {
  // Three pages of one chapter to which Readium gives the same position in the whole book.
  const at = (progression: number): Locator => ({
    href: "c1.xhtml",
    type: "application/xhtml+xml",
    locations: { progression, totalProgression: 0.1 },
  });

  it("tells neighboring pages apart", () => {
    expect(samePosition(at(0.2), at(0.2))).toBe(true);
    expect(samePosition(at(0.2), at(0.21))).toBe(false);
  });

  it("finds a bookmark on the page that holds it, whatever size of page it was made on", () => {
    expect(onPage(at(0.2), at(0.2), 0.21)).toBe(true);
    expect(onPage(at(0.205), at(0.2), 0.21)).toBe(true);
    expect(onPage(at(0.21), at(0.2), 0.21)).toBe(false);
    expect(onPage(at(0.2), { ...at(0.2), href: "c2.xhtml" }, 0.21)).toBe(false);
  });
});

describe("toEpubPreferences", () => {
  it("clamps out-of-range typography and maps theme colors", () => {
    const prefs = toEpubPreferences({
      ...DEFAULT_SETTINGS,
      theme: "dark",
      fontSize: 9,
      lineHeight: 0.1,
    });
    expect(prefs.fontSize).toBe(FONT_SIZE_RANGE.max);
    expect(prefs.lineHeight).toBe(LINE_HEIGHT_RANGE.min);
    expect(prefs.backgroundColor).toBe("#131314");
    expect(prefs.textColor).toBe("#F3F3F1");
  });

  it("forces one column in scroll mode", () => {
    expect(toEpubPreferences({ ...DEFAULT_SETTINGS, scroll: true, columns: 2 }).columnCount).toBe(
      1,
    );
    expect(toEpubPreferences({ ...DEFAULT_SETTINGS, scroll: false, columns: 2 }).columnCount).toBe(
      2,
    );
  });
});

describe("openingPlace", () => {
  const at = (href: string, progression: number, fragments: string[] = []): Locator => ({
    href,
    type: "text/html",
    locations: { progression, fragments },
  });
  const kept = JSON.stringify(at("2.xhtml", 0.4));

  it("opens at the place kept in this browser, unless the page asks for somewhere else", () => {
    expect(openingPlace(kept, null)?.locations?.progression).toBe(0.4);
    expect(openingPlace(kept, at("2.xhtml", 1e-9))?.locations?.progression).toBe(0.4);
    for (const asked of [at("3.xhtml", 0), at("2.xhtml", 0.7), at("2.xhtml", 0, ["part-2"])])
      expect(openingPlace(kept, asked)).toBe(asked);
  });

  it("ignores what it cannot read", () => {
    const asked = at("3.xhtml", 0);
    for (const bad of [null, "", "{", "null", "3", '{"href":1}'])
      expect(openingPlace(bad, asked)).toBe(asked);
  });
});
