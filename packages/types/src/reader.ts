/** A reading position (Readium locator JSON); the server stores it as given. */
export type Locator = Record<string, unknown>;

export interface PopularHighlight {
  normalizedText: string;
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
