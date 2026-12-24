import { describe, expect, it } from "vitest";
import { pageKeyAction } from "../app/components/reader/reader-writes";
import { takesLiterata } from "../app/lib/reader/book-font";
import { parseLayers } from "../app/lib/reader/marks";
import { DEFAULT_SETTINGS, parseSettings, withChoice } from "../app/lib/reader/settings";

const key = (
  k: string,
  mods: Partial<Record<"altKey" | "ctrlKey" | "metaKey" | "shiftKey", boolean>> = {},
) => ({
  key: k,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...mods,
});

// No DOM in workerd: a target answers `closest` for the selectors it matches.
const target = (matches: string[], isContentEditable = false) =>
  ({
    isContentEditable,
    closest: (selector: string) => (matches.some((m) => selector.includes(m)) ? {} : null),
  }) as unknown as Element;

describe("pageKeyAction", () => {
  it("turns pages with the arrows, Page keys and Space", () => {
    expect(pageKeyAction(key("ArrowRight"), null)).toBe("next");
    expect(pageKeyAction(key("PageDown"), null)).toBe("next");
    expect(pageKeyAction(key(" "), null)).toBe("next");
    expect(pageKeyAction(key("ArrowLeft"), null)).toBe("prev");
    expect(pageKeyAction(key("PageUp"), null)).toBe("prev");
  });
  it("leaves the browser's Back and Forward alone", () => {
    expect(pageKeyAction(key("ArrowLeft", { altKey: true }), null)).toBeNull();
    expect(pageKeyAction(key("ArrowRight", { metaKey: true }), null)).toBeNull();
    expect(pageKeyAction(key("ArrowRight", { ctrlKey: true }), null)).toBeNull();
    expect(pageKeyAction(key("ArrowRight", { shiftKey: true }), null)).toBeNull();
  });
  it("does not take Space from a focused button, link, tab, menu item or summary, which it activates", () => {
    for (const el of ["button", "a[href]", "summary", "[role=tab]", "[role=menuitem]"])
      expect(pageKeyAction(key(" "), target([el])), el).toBeNull();
    expect(pageKeyAction(key("ArrowRight"), target(["button"]))).toBe("next");
  });
  it("leaves keys typed into a field, select, slider or editable text alone", () => {
    expect(pageKeyAction(key("ArrowRight"), target(["input"]))).toBeNull();
    expect(pageKeyAction(key(" "), target(["textarea"]))).toBeNull();
    expect(pageKeyAction(key("ArrowRight"), target([], true))).toBeNull();
    expect(pageKeyAction(key(" "), target(["select"]))).toBeNull();
    expect(pageKeyAction(key("ArrowLeft"), target(["[role=slider]"]))).toBeNull();
  });
});

describe("stored reader preferences", () => {
  it("falls back to the defaults for malformed or empty storage", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("{not json")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("[1,2]")).toEqual(DEFAULT_SETTINGS);
    expect(parseLayers("42")).toEqual({ mine: true, read: true, friends: true, everyone: false });
  });
  it("keeps known keys of the right type and drops the rest", () => {
    const s = parseSettings(
      JSON.stringify({ theme: "dark", fontSize: "big", margin: 56, extra: 1 }),
    );
    expect(s.theme).toBe("dark");
    expect(s.fontSize).toBe(DEFAULT_SETTINGS.fontSize);
    expect(s.margin).toBe(56);
    expect("extra" in s).toBe(false);
  });
  it("opens in the site's theme until the reader picks one, whatever else they set", () => {
    const larger = withChoice(null, { fontSize: 1.2 });
    expect(parseSettings(larger, "dark")).toMatchObject({ theme: "dark", fontSize: 1.2 });
    const light = withChoice(larger, { theme: "light" });
    expect(parseSettings(light, "dark")).toMatchObject({ theme: "light", fontSize: 1.2 });
  });
  it("refuses a theme or column count outside the set", () => {
    const s = parseSettings(JSON.stringify({ theme: "neon", columns: 7 }));
    expect(s.theme).toBe(DEFAULT_SETTINGS.theme);
    expect(s.columns).toBe(1);
    expect(parseLayers(JSON.stringify({ mine: false, read: "yes" }))).toEqual({
      mine: false,
      read: true,
      friends: true,
      everyone: false,
    });
  });
});

describe("takesLiterata", () => {
  it("sets the languages whose letters the files hold", () => {
    for (const language of ["en", "en-GB", "en_US", "eng", "fr", "de-CH"])
      expect(takesLiterata(language, "")).toBe(true);
  });
  it("leaves every other language, and one it cannot read, in the book's own face", () => {
    for (const language of [
      "ru",
      "el",
      "ar",
      "he",
      "ja",
      "zh-Hant",
      "hi",
      "pl",
      "tr",
      "vi",
      "",
      "?",
    ])
      expect(takesLiterata(language, "")).toBe(false);
  });
  it("leaves a fixed-layout page alone, and not one sized to the screen", () => {
    expect(takesLiterata("en", "width=600, height=800")).toBe(false);
    expect(takesLiterata("en", "width=device-width, initial-scale=1")).toBe(true);
  });
});
