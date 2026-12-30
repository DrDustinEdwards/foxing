// Pure Locator helpers for the reader (no DOM, no ts-toolkit imports, so unit-testable): highlight tints and selection-Locator enrichment.
import type { HighlightColor } from "@foxing/core";
import type { BuiltinDecorationStyle, DecorationLayout } from "@readium/navigator";
import type { ReaderTheme } from "./settings";

export interface Locator {
  href: string;
  type: string;
  title?: string;
  locations?: Record<string, unknown>;
  text?: { before?: string; highlight?: string; after?: string; [k: string]: unknown };
  [k: string]: unknown;
}

/** Highlight tints per theme: concrete hex because decorations render inside the content iframe, where the app's CSS vars are not defined. */
const HL_TINTS: Record<ReaderTheme, Record<HighlightColor, string>> = {
  light: {
    amber: "#FEF0C0",
    auburn: "#FAD8C8",
    yellow: "#FAF3C6",
    sage: "#C8EDD5",
    cobalt: "#C8DFEF",
    crimson: "#F5D0DC",
    purple: "#DFD3EE",
  },
  sepia: {
    amber: "#F3D27A",
    auburn: "#EFB596",
    yellow: "#E9DC6C",
    sage: "#A9D6B3",
    cobalt: "#A6C8DE",
    crimson: "#E8ABBD",
    purple: "#C8B3DF",
  },
  dark: {
    amber: "#6B4E12",
    auburn: "#73391C",
    yellow: "#5F5410",
    sage: "#235A3A",
    cobalt: "#214A6C",
    crimson: "#6A263C",
    purple: "#4D386E",
  },
};

export function tintFor(color: HighlightColor, theme: ReaderTheme): string {
  return HL_TINTS[theme][color];
}

// The fill for a highlight/note. What is a click target is decided by the group it is drawn in (engine.client.ts).
export function decorationStyleFor(
  color: HighlightColor,
  theme: ReaderTheme,
): BuiltinDecorationStyle {
  // Readium would darken the tint until it stood out like text, which turns amber to olive: a fill is behind the text, not read.
  return { type: "highlight", tint: tintFor(color, theme), enforceContrast: false };
}

// Another reader's annotation: an underline in the author's color, visibly distinct from your fill.
export function otherDecorationStyleFor(
  color: HighlightColor,
  theme: ReaderTheme,
): BuiltinDecorationStyle {
  return { type: "underline", tint: tintFor(color, theme) };
}

// The popular-highlights layer: a faint underline so it stays ambient.
export function popularDecorationStyleFor(theme: ReaderTheme): BuiltinDecorationStyle {
  const tint = theme === "dark" ? "#3A3A3A" : "#D8D2C4";
  return { type: "underline", tint };
}

// The "has a note" outline box, a second decoration; outline + layout:bounds always renders via the DOM overlay (the CSS Highlight API only fills backgrounds).
export function noteOutlineStyleFor(
  color: HighlightColor,
  theme: ReaderTheme,
): BuiltinDecorationStyle {
  return { type: "outline", tint: tintFor(color, theme), layout: "bounds" as DecorationLayout };
}

export interface SelectionContext {
  before?: string;
  after?: string;
  cssSelector?: string;
}

/**
 * Enriches a raw selection Locator so annotations re-anchor to the right occurrence: keeps text.before/after and
 * cssSelector, and merges the current position's progression so jump-to-annotation does not rely on text re-anchoring
 * alone. Extras the navigator already provided are preserved.
 */
export function enrichSelectionLocator(
  base: Locator,
  ctx: SelectionContext,
  positionLocations: Record<string, unknown> | undefined,
): Locator {
  const text = {
    ...base.text,
    ...(ctx.before !== undefined ? { before: ctx.before } : {}),
    ...(ctx.after !== undefined ? { after: ctx.after } : {}),
  };
  const locations: Record<string, unknown> = {
    ...positionLocations,
    ...base.locations,
    ...(ctx.cssSelector ? { cssSelector: ctx.cssSelector } : {}),
  };
  return { ...base, text, locations };
}

const CLOSE = 1e-4;

/** A signed-out reader's place in a book, kept in their browser. */
export const placeKey = (bookId: string) => `foxing.reader.place.${bookId}`;

/** Where the book opens: the place kept in this browser when the page names none, or names only the top of the same chapter. */
export function openingPlace(kept: string | null, given: Locator | null): Locator | null {
  if (!kept) return given;
  let place: Locator | null;
  try {
    place = JSON.parse(kept) as Locator | null;
  } catch {
    return given;
  }
  if (typeof place?.href !== "string") return given;
  if (!given) return place;
  const fragments = given.locations?.fragments;
  const top = progressionOf(given) < CLOSE && !(Array.isArray(fragments) && fragments.length > 0);
  return top && given.href === place.href ? place : given;
}

export function samePosition(a: Locator | null, b: Locator | null): boolean {
  if (!a || !b || a.href !== b.href) return false;
  return Math.abs(progressionOf(a) - progressionOf(b)) < CLOSE;
}

/** Whether a mark is on the page that starts at `page` and ends `end` of the way through its file, whatever screen it was made on. */
export function onPage(mark: Locator | null, page: Locator | null, end: number): boolean {
  if (!mark || !page || mark.href !== page.href) return false;
  const at = progressionOf(mark);
  return samePosition(mark, page) || (at > progressionOf(page) && at < end - CLOSE);
}

/** How far through its file a place is. The book's total is Readium's nearest position, which several pages share. */
function progressionOf(loc: Locator): number {
  const l = loc.locations ?? {};
  const v = typeof l.progression === "number" ? l.progression : l.totalProgression;
  return typeof v === "number" ? v : 0;
}
