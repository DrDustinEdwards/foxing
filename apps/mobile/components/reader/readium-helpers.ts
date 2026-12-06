import { getChapterContent } from "@/lib/epub-content";
import type { ReaderSettings } from "@/components/reader/reader-types";
import type { Locator, Preferences } from "react-native-readium";

export function toSoftTint(hex: string): string {
  if (/^#[0-9a-f]{6}$/i.test(hex)) return hex + "33";
  if (/^#[0-9a-f]{8}$/i.test(hex)) return hex;
  return hex;
}

export function splitSentences(chapterText: string): string[] {
  const parts = (chapterText ?? "").replace(/\s+/g, " ").match(/[^.!?]+[.!?]+["')\]]*\s*/g) ?? [];
  return parts.map((s) => s.trim()).filter((s) => s.length > 0);
}

const READIUM_THEME: Record<ReaderSettings["canvasTheme"], "light" | "dark" | "sepia"> = {
  default: "light",
  sepia: "sepia",
  dark: "dark",
  oled: "dark",
};

export function settingsToReadiumPreferences(s: ReaderSettings): Preferences {
  return {
    theme: READIUM_THEME[s.canvasTheme],
    fontSize: Math.max(0.5, Math.min(2.0, s.fontSize / 16)),
  };
}

// Readium's Locator is stored whole, stringified; any string that is not Locator JSON decodes to undefined.
export function decodeLocator(cfi: string | undefined): Locator | undefined {
  if (!cfi) return undefined;
  if (!cfi.startsWith("{")) return undefined;
  try {
    const parsed = JSON.parse(cfi) as Locator;
    if (parsed && typeof parsed.href === "string") return parsed;
  } catch {
    return undefined;
  }
  return undefined;
}

export function encodeLocator(locator: Locator | Record<string, unknown>): string {
  return JSON.stringify(locator);
}

export function locatorKey(locator: { href: string; text?: { highlight?: string } }): string {
  return `${locator.href}|${(locator.text?.highlight ?? "").slice(0, 200)}`;
}

/** Contents rows for Go To: each carries a real Locator so a tap can navigate (decodeLocator refuses anything but JSON). */
export function tocFromLinks(
  links: Array<{ href: string; title?: string | null; type?: string | null }>,
): Array<{ label: string; href: string; cfi: string | null }> {
  return links
    .filter((link) => !!link.href)
    .map((link) => ({
      label: link.title ?? link.href,
      href: link.href,
      cfi: encodeLocator({
        href: link.href,
        type: link.type ?? "application/xhtml+xml",
        title: link.title ?? undefined,
      }),
    }));
}

/** The reading position nearest a 0..1 fraction of the book, or null when there are none. */
export function closestPosition(positions: Locator[], fraction: number): Locator | null {
  const clamped = Math.max(0, Math.min(1, fraction));
  let closest: Locator | null = null;
  let closestDiff = Infinity;
  for (const p of positions) {
    const diff = Math.abs((p.locations?.totalProgression ?? 0) - clamped);
    if (diff < closestDiff) {
      closestDiff = diff;
      closest = p;
    }
  }
  return closest;
}

/** Words on one page of a chapter: its word count over the number of reading positions inside it; 0 when unknown. */
export async function chapterWordsPerPage(
  epubUrl: string,
  href: string,
  positions: Locator[],
): Promise<number> {
  try {
    const { text } = await getChapterContent(epubUrl, href);
    const words = text.split(/\s+/).filter(Boolean).length;
    return Math.round(words / (positions.filter((p) => p.href === href).length || 1));
  } catch {
    return 0;
  }
}
