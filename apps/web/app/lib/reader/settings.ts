// Pure reader-settings model and mapping to Readium EpubPreferences, framework-free so it is unit-testable.
import type { IEpubPreferences } from "@readium/navigator";

export type ReaderTheme = "light" | "sepia" | "dark";

export interface ReaderSettings {
  theme: ReaderTheme;
  fontSize: number; // fraction: 1.0 = 100%
  lineHeight: number; // unitless
  margin: number; // page gutter, px
  columns: 1 | 2;
  scroll: boolean;
}

export const DEFAULT_SETTINGS: ReaderSettings = {
  theme: "light",
  fontSize: 1,
  lineHeight: 1.5,
  margin: 40,
  columns: 1,
  scroll: false,
};

export const SETTINGS_KEY = "foxing.reader.settings";

export const FONT_SIZE_RANGE = { min: 0.7, max: 1.8, step: 0.1 } as const;
export const LINE_HEIGHT_RANGE = { min: 1.2, max: 2.2, step: 0.1 } as const;
export const MARGIN_RANGE = { min: 16, max: 96, step: 8 } as const;

/** The page colors, as Readium takes them; styles/reader-view.css paints everything around the page in the same ones. */
export const READING_CANVAS: Record<ReaderTheme, { bg: string; text: string; link: string }> = {
  light: { bg: "#FFFFFF", text: "#1B1B1D", link: "#9A3F16" },
  sepia: { bg: "#F5EDDA", text: "#2A1E12", link: "#9A3F16" },
  dark: { bg: "#131314", text: "#F3F3F1", link: "#EC8A52" },
};

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Readium EpubPreferences subset; typography is applied post-load so an out-of-range value cannot block the first render. */
export function toEpubPreferences(s: ReaderSettings): IEpubPreferences {
  const canvas = READING_CANVAS[s.theme];
  return {
    scroll: s.scroll,
    columnCount: s.scroll ? 1 : s.columns,
    // Ragged right with split words reads choppy, whatever the book's own style sheet asks for.
    hyphens: false,
    fontSize: clamp(s.fontSize, FONT_SIZE_RANGE.min, FONT_SIZE_RANGE.max),
    lineHeight: clamp(s.lineHeight, LINE_HEIGHT_RANGE.min, LINE_HEIGHT_RANGE.max),
    pageGutter: clamp(s.margin, MARGIN_RANGE.min, MARGIN_RANGE.max),
    backgroundColor: canvas.bg,
    textColor: canvas.text,
    linkColor: canvas.link,
    visitedColor: canvas.link,
  };
}

/** Minimal, guaranteed-safe preferences for the initial navigator construction. */
export function initialEpubPreferences(s: ReaderSettings): IEpubPreferences {
  return { scroll: s.scroll, columnCount: s.scroll ? 1 : s.columns, hyphens: false };
}

function storedObject(raw: string | null): Record<string, unknown> {
  try {
    const stored: unknown = JSON.parse(raw ?? "null");
    return stored && typeof stored === "object" && !Array.isArray(stored) ? { ...stored } : {};
  } catch {
    return {};
  }
}

/** Keeps only the keys `defaults` has, and only values of the same type: the stored JSON is whatever this browser held. */
export function pickKnown<T extends object>(defaults: T, raw: string | null): T {
  const stored = storedObject(raw);
  return Object.fromEntries(
    Object.entries(defaults).map(([key, fallback]) => [
      key,
      typeof stored[key] === typeof fallback ? stored[key] : fallback,
    ]),
  ) as T;
}

/** What to store after a change: only what the reader has chosen, so a new font size does not also fix the theme. */
export function withChoice(raw: string | null, patch: Partial<ReaderSettings>): string {
  return JSON.stringify({ ...storedObject(raw), ...patch });
}

/** `siteTheme` is what the rest of the site shows; the page follows it until the reader picks a theme of its own. */
export function parseSettings(
  raw: string | null,
  siteTheme: "light" | "dark" = "light",
): ReaderSettings {
  const s = pickKnown({ ...DEFAULT_SETTINGS, theme: siteTheme }, raw);
  // The same type is not enough for the enums: a theme or column count outside the set falls back.
  return {
    ...s,
    theme: Object.hasOwn(READING_CANVAS, s.theme) ? s.theme : siteTheme,
    columns: s.columns === 2 ? 2 : 1,
    fontSize: Number.isFinite(s.fontSize) ? s.fontSize : DEFAULT_SETTINGS.fontSize,
    lineHeight: Number.isFinite(s.lineHeight) ? s.lineHeight : DEFAULT_SETTINGS.lineHeight,
    margin: Number.isFinite(s.margin) ? s.margin : DEFAULT_SETTINGS.margin,
  };
}

/**
 * The end of root.tsx's no-flash script on the reader's page: the server does not know this browser's reading theme, and a
 * dark one would open on a white flash. The whole document takes the page's theme, so the bars, panels and controls agree
 * with it; `data-canvas` names it for sepia, and `data-site` keeps the site's own.
 */
export const CANVAS_SCRIPT = `try{var h=document.documentElement.dataset;h.site=h.theme;var t=JSON.parse(localStorage.getItem("${SETTINGS_KEY}")).theme;if(${JSON.stringify(Object.keys(READING_CANVAS))}.includes(t)){h.canvas=t;h.theme=t==="dark"?"dark":"light"}}catch(e){}`;
