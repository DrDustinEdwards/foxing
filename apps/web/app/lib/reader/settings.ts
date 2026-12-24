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

export const READING_CANVAS: Record<ReaderTheme, { bg: string; text: string }> = {
  light: { bg: "#FFFFFF", text: "#1B1B1D" },
  sepia: { bg: "#F5EDDA", text: "#2A1E12" },
  dark: { bg: "#131314", text: "#F3F3F1" },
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
    fontSize: clamp(s.fontSize, FONT_SIZE_RANGE.min, FONT_SIZE_RANGE.max),
    lineHeight: clamp(s.lineHeight, LINE_HEIGHT_RANGE.min, LINE_HEIGHT_RANGE.max),
    pageGutter: clamp(s.margin, MARGIN_RANGE.min, MARGIN_RANGE.max),
    backgroundColor: canvas.bg,
    textColor: canvas.text,
  };
}

/** Minimal, guaranteed-safe preferences for the initial navigator construction. */
export function initialEpubPreferences(s: ReaderSettings): IEpubPreferences {
  return { scroll: s.scroll, columnCount: s.scroll ? 1 : s.columns };
}

/** Keeps only the keys `defaults` has, and only values of the same type: the stored JSON is whatever this browser held. */
export function pickKnown<T extends object>(defaults: T, raw: string | null): T {
  if (!raw) return defaults;
  try {
    const stored: unknown = JSON.parse(raw);
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) return defaults;
    const known = defaults as Record<string, unknown>;
    const out: Record<string, unknown> = { ...known };
    for (const [key, fallback] of Object.entries(known)) {
      const value = (stored as Record<string, unknown>)[key];
      if (typeof value === typeof fallback) out[key] = value;
    }
    return out as T;
  } catch {
    return defaults;
  }
}

export function parseSettings(raw: string | null): ReaderSettings {
  const s = pickKnown(DEFAULT_SETTINGS, raw);
  // The same type is not enough for the enums: a theme or column count outside the set falls back.
  return {
    ...s,
    theme: Object.hasOwn(READING_CANVAS, s.theme) ? s.theme : DEFAULT_SETTINGS.theme,
    columns: s.columns === 2 ? 2 : 1,
    fontSize: Number.isFinite(s.fontSize) ? s.fontSize : DEFAULT_SETTINGS.fontSize,
    lineHeight: Number.isFinite(s.lineHeight) ? s.lineHeight : DEFAULT_SETTINGS.lineHeight,
    margin: Number.isFinite(s.margin) ? s.margin : DEFAULT_SETTINGS.margin,
  };
}
