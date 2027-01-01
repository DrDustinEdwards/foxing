import type { BookCard, ProfileSummary } from "./common";
import type { ReadCard } from "./reads";
import type { PopularHighlight } from "./reader";

export interface SearchSuggest {
  books: { id: string; slug: string; title: string; author: string; coverUrl: string | null }[];
  authors: { slug: string | null; name: string; bookCount: number }[];
  people: { username: string; displayName: string }[];
  clubs: { id: string; slug: string; name: string; kind: "club" | "read" }[];
}

/** The fixed genre list readers see: books.subjects holds these slugs; a raw Library of Congress heading is mapped onto one by HEADING_GENRES or left out, never shown as a genre. */
export const GENRES = [
  { slug: "literary-fiction", label: "Literary fiction" },
  { slug: "mystery", label: "Mystery" },
  { slug: "adventure", label: "Adventure" },
  { slug: "fantasy", label: "Fantasy" },
  { slug: "drama", label: "Drama" },
  { slug: "romance", label: "Romance" },
  { slug: "science-fiction", label: "Science fiction" },
  { slug: "children", label: "Children's" },
  { slug: "biography", label: "Biography" },
  { slug: "historical-fiction", label: "Historical fiction" },
  { slug: "philosophy", label: "Philosophy" },
  { slug: "poetry", label: "Poetry" },
  { slug: "short-stories", label: "Short stories" },
  { slug: "humor", label: "Humor" },
  { slug: "horror", label: "Horror" },
] as const;
export type GenreSlug = (typeof GENRES)[number]["slug"];

export interface GenreFacet {
  subject: string;
  label: string;
  count: number;
}

export interface BrowsePage {
  books: BookCard[];
  total: number;
  page: number;
  pageCount: number;
  genres: GenreFacet[];
}

export interface SearchPage extends BrowsePage {
  q: string;
  fuzzy: boolean;
  authors: { slug: string; name: string; bookCount: number }[];
  people: SearchSuggest["people"];
  clubs: SearchSuggest["clubs"];
}

export interface DiscoverPage {
  todaysPick: {
    source: "botm" | "staff";
    book: {
      slug: string;
      title: string;
      author: string;
      coverUrl: string | null;
      description: string | null;
      publicationYear: number | null;
      yearLabel: string | null;
    };
    note: string | null;
  } | null;
  staffPicks: BookCard[];
  awardWinners: BookCard[];
  trending: BookCard[];
  newest: BookCard[];
  reads: ReadCard[];
  genres: GenreFacet[];
  eras: { slug: string; label: string }[];
  lengths: { slug: string; label: string }[];
}

export interface AuthorPage {
  slug: string;
  name: string;
  bookCount: number;
  yearRange: { first: number; last: number } | null;
  bio: string | null;
  books: BookCard[];
}

interface BookDetail extends BookCard {
  /** The hue of the cover's one clear color, for the book page's header. */
  coverHue: number | null;
  description: string | null;
  language: string;
  wordCount: number | null;
  /** Its length in pages, where Open Library gave one. */
  pageCount: number | null;
  subjects: string[];
  seriesName: string | null;
  seriesOrder: number | null;
  isbn13: string | null;
  publisher: string | null;
  /** Mean rating out of 5, from readers' latest diary entries. */
  rating: number | null;
  ratingCount: number;
  /** Community books have a page but are not in the catalog and cannot be read here. */
  community: boolean;
}

interface BookReview {
  id: string;
  author: ProfileSummary | null;
  ratingHalf: number | null;
  review: string;
  containsSpoilers: boolean;
  logDate: number | null;
}

export interface BuyLink {
  retailer: "bookshop" | "amazon" | "library";
  label: string;
  url: string;
  sponsored: boolean;
}

/** GET /books/:idOrSlug: everything the book page shows that is the same for every
 *  reader. The reader's own shelf state is GET /library/:bookId. */
export interface BookPage {
  book: BookDetail;
  buys: BuyLink[];
  awards: { awardSlug: string; awardName: string; year: number | null; distinction: string }[];
  related: BookCard[];
  moreByAuthor: BookCard[];
  nextInSeries: BookCard | null;
  /** Generated once per catalog book; null until it has been. */
  ai: {
    description: string | null;
    authorBio: string | null;
    similarBooks: string | null;
    readingOrder: string | null;
  };
  reviews: BookReview[];
  reads: ReadCard[];
  popular: PopularHighlight[];
  readerCount: number;
}

export interface Recommendation {
  bookId: string;
  slug: string;
  title: string;
  author: string;
  coverUrl: string | null;
  publicationYear: number | null;
  yearLabel: string | null;
  reason: string;
}

export interface Recommendations {
  recommendations: Recommendation[];
  aiPersonalized: boolean;
  isPlus: boolean;
  /** A Plus reader with no picks kept from the AI: a POST would give them some. */
  canAsk: boolean;
  /** A Plus reader who has not agreed to AI help yet: show AI_PICKS_CONSENT, and ask only after their yes. */
  consentRequired: boolean;
}

interface PickBook {
  slug: string;
  title: string;
  author: string;
  coverUrl: string | null;
  publicationYear: number | null;
  yearLabel: string | null;
}

export interface BotmEntry {
  id: string;
  year: number;
  month: number;
  category: string | null;
  curatorNote: string | null;
  book: (PickBook & { description: string | null }) | null;
}

export interface PickClubSummary {
  slug: string;
  name: string;
  shortName: string;
  description: string | null;
  curator: string | null;
  logoUrl: string | null;
  focus: string | null;
  pickCount: number;
}

interface PickEntry {
  id: string;
  pickYear: number | null;
  pickMonth: number | null;
  category: string | null;
  curatorQuote: string | null;
  notes: string | null;
  officialUrl: string | null;
  book: PickBook;
}

export type PickClubPage = PickClubSummary & { picks: PickEntry[] };

/** A book the Chrome extension tags on a bookstore's page. */
export interface ExtensionBook {
  slug: string;
  title: string;
  author: string;
  /** Foxing has the text: anyone can read it there. */
  free: boolean;
  /** What it is known for, each in words to show: "Reese's Book Club pick", "Pulitzer Prize for Fiction, 1929". */
  marks: string[];
}

export interface AwardSummary {
  slug: string;
  name: string;
  scope: string | null;
  count: number;
}

export interface AwardDetail {
  slug: string;
  name: string;
  scope: string | null;
  entries: { year: number | null; distinction: string; book: BookCard }[];
}

export interface JournalCard {
  slug: string;
  title: string;
  excerpt: string | null;
  coverImageUrl: string | null;
  publishedAt: number | null;
  readingTimeMinutes: number | null;
}

/** A Journal post to read: its body as the website's own HTML, out of Prelum's allowlist. */
export interface JournalPost {
  slug: string;
  title: string;
  author: string | null;
  /** Null when Carrel hides the date. */
  publishedAt: number | null;
  readingTimeMinutes: number | null;
  cover: { src: string; alt: string; width: number | null; height: number | null } | null;
  /** The series it belongs to and that series' live parts in order, this one among them. */
  series: { name: string; parts: { slug: string; title: string }[] } | null;
  html: string;
}

/** A notice from Foxing: a banner on every page, or at the top of the home page or the Journal. */
export interface Announcement {
  id: string;
  title: string;
  body: string;
  placement: "banner" | "home" | "journal";
  linkUrl: string | null;
  linkLabel: string;
}
