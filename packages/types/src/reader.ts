/** A reading position (Readium locator JSON). The server keeps every other field it is sent as it is. */
export type Locator = {
  href: string;
  type: string;
  title?: string;
  locations?: {
    fragments?: string[];
    progression?: number;
    totalProgression?: number;
    position?: number;
  };
  text?: { before?: string; highlight?: string; after?: string };
};

export interface PopularHighlight {
  /** The key it is counted by: lowercased, without accents or punctuation. */
  normalizedText: string;
  /** The passage as the first reader marked it. */
  quote: string;
  count: number;
  locator: Locator | null;
}

export interface ReaderPage {
  book: {
    id: string;
    slug: string;
    title: string;
    author: string;
    epubUrl: string;
    /** The catalog language code (such as "en"), for read-aloud. */
    language: string;
  };
  /** Where the reader left off; null when signed out or never opened. */
  initialLocator: Locator | null;
  shareableClubs: { id: string; name: string }[];
}
