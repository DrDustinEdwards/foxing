// Pure Locator helpers for the reader (no DOM, no ts-toolkit imports, so unit-testable): highlight tints and selection-Locator enrichment.
import type { HighlightColor } from "@foxing/core";
import type { BuiltinDecorationStyle, DecorationLayout } from "@readium/navigator";

export interface Locator {
  href: string;
  type: string;
  title?: string;
  locations?: Record<string, unknown>;
  text?: { before?: string; highlight?: string; after?: string; [k: string]: unknown };
  [k: string]: unknown;
}

/** Highlight tints per theme: concrete hex because decorations render inside the content iframe, where the app's CSS vars are not defined. */
const HL_TINTS: Record<"lightish" | "dark", Record<HighlightColor, string>> = {
  lightish: {
    amber: "#FEF0C0",
    auburn: "#FAD8C8",
    yellow: "#FAF3C6",
    sage: "#C8EDD5",
    cobalt: "#C8DFEF",
    crimson: "#F5D0DC",
    purple: "#DFD3EE",
  },
  dark: {
    amber: "#2E2008",
    auburn: "#2E1808",
    yellow: "#3D360B",
    sage: "#0A1E12",
    cobalt: "#081018",
    crimson: "#20080E",
    purple: "#231532",
  },
};

export function tintFor(color: HighlightColor, theme: "light" | "sepia" | "dark"): string {
  return HL_TINTS[theme === "dark" ? "dark" : "lightish"][color];
}

// The fill for a highlight/note. What is a click target is decided by the group it is drawn in (engine.client.ts).
export function decorationStyleFor(
  color: HighlightColor,
  theme: "light" | "sepia" | "dark",
): BuiltinDecorationStyle {
  return { type: "highlight", tint: tintFor(color, theme) };
}

// Another reader's annotation: an underline in the author's color, visibly distinct from your fill.
export function otherDecorationStyleFor(
  color: HighlightColor,
  theme: "light" | "sepia" | "dark",
): BuiltinDecorationStyle {
  return { type: "underline", tint: tintFor(color, theme) };
}

// The popular-highlights layer: a faint underline so it stays ambient.
export function popularDecorationStyleFor(
  theme: "light" | "sepia" | "dark",
): BuiltinDecorationStyle {
  const tint = theme === "dark" ? "#3A3A3A" : "#D8D2C4";
  return { type: "underline", tint };
}

// The "has a note" outline box, a second decoration; outline + layout:bounds always renders via the DOM overlay (the CSS Highlight API only fills backgrounds).
export function noteOutlineStyleFor(
  color: HighlightColor,
  theme: "light" | "sepia" | "dark",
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
