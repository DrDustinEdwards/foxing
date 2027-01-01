import type { HighlightColor } from "@foxing/core/enums";
import type { CanvasTheme } from "@/lib/reader-settings";

export interface ReaderSettings {
  fontSize: number;
  canvasTheme: CanvasTheme;
  theme: { background: string; text: string };
}

/** A line of the book's contents. */
export interface TocItem {
  label: string;
  spot: string;
  /** How many entries it sits under. */
  depth: number;
}

export interface PassagePillState {
  text: string;
  spot: string;
}

/** The chapter the page is in. `jumped` when the reader came to it by a jump and not by reading on. */
export interface ReaderChapterPlace {
  href: string;
  title: string;
  jumped: boolean;
}

/** A chapter's words, and how far into them the page is, from 0 to 1. */
export interface ChapterText {
  text: string;
  progression: number;
}

export interface ReaderRef {
  goTo: (spot: string) => void;
  jumpToProgress: (fraction: number) => void;
  applySettings: (settings: ReaderSettings) => void;
  addHighlight: (spot: string, color: HighlightColor) => void;
  removeHighlight: (spot: string) => void;
  setHighlightColors: (map: Record<HighlightColor, string>) => void;
  setPassageComments: (comments: PassagePillState[], color: string) => void;
  setPopularHighlights: (spots: string[], color: string) => void;
  highlightSentence: (sentence: string | null) => void;
  getChapterText: () => Promise<ChapterText>;
  /** Turns to the next chapter with words in it; null at the end of the book, or once it is no longer `wanted`. */
  nextChapterText: (wanted: () => boolean) => Promise<ChapterText | null>;
  getToc: () => TocItem[];
}

/** A selection of one word, with the words around it. */
export interface WordPillState extends PassagePillState {
  surroundingText: string;
}
