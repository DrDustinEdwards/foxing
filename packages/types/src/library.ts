import type { BookFormat, BookRef, NextCursor, ShelfStatus } from "./common";
import type { FileStatus } from "./services";

export interface LibraryEntry {
  bookId: string;
  status: ShelfStatus;
  progressPct: number;
  title: string;
  author: string;
  slug: string;
  coverUrl: string | null;
  updatedAt: number;
  finishedAt: number | null;
  /** Foxing has its text, so it opens in the reader. */
  readable: boolean;
  /** The reader's own upload: it opens once it is ready. Null for any other book. */
  fileStatus: FileStatus | null;
  /** Why it failed, to show the reader. */
  fileProblem: string | null;
}

export type LibrarySort = "updated" | "title" | "author" | "finished";

/** GET /library?status=: one status of the reader's library, a page at a time, with how many books each status holds. */
export interface LibraryPage {
  books: LibraryEntry[];
  counts: Partial<Record<ShelfStatus, number>>;
  nextCursor: NextCursor;
}

export interface Shelf {
  id: string;
  name: string;
  description: string | null;
  isPublic: boolean;
}

export interface ShelfDetail {
  shelf: Shelf;
  /** `updatedAt` is 0 for a book that is on the shelf but not in the library. */
  books: (BookRef &
    Pick<LibraryEntry, "progressPct" | "updatedAt" | "readable" | "fileStatus" | "fileProblem">)[];
}

export interface Goal {
  id: string;
  type: string;
  target: number;
  periodType: "year" | "month" | "week";
  year: number;
  month: number | null;
  week: number | null;
}

export interface GoalWithProgress {
  goal: Goal;
  progress: number;
}

export interface Streak {
  currentStreak: number;
  longestStreak: number;
  totalBooksFinished: number;
  totalHighlights: number;
  totalNotes: number;
  totalPagesRead: number;
  totalWordsLookedUp: number;
  lastReadDate: number | null;
}

export interface VocabularyWord {
  id: string;
  bookId: string | null;
  bookTitle: string | null;
  word: string;
  definition: string;
  contextSentence: string | null;
  mastered: boolean;
  lookedUpAt: number;
}

export interface RecapBook {
  bookId: string;
  title: string;
  author: string;
  slug: string;
  coverUrl: string | null;
  ratingHalf: number | null;
}

/** GET /recap/:year (the reader's own) and /u/:username/recap/:year: Year in Reading. */
export interface RecapPage {
  recap: {
    year: number;
    booksFinished: number;
    totalWords: number;
    distinctAuthors: number;
    averageRating: number | null;
    topBooks: RecapBook[];
    finished: RecapBook[];
  };
  displayName: string;
  username: string;
  monthly: number[];
  genres: { name: string; value: number }[];
  /** The book the reader highlighted most that year; null when there is none, or for anyone but them. */
  mostHighlighted: { title: string; author: string; count: number } | null;
}

/** GET /stats: the reader's year in numbers, and the last week of reading sessions. */
export interface ReadingStats {
  year: number;
  finishedThisYear: number;
  monthly: number[];
  genres: { name: string; value: number }[];
  booksYearGoalTarget: number | null;
  streak: Streak;
  /** The last 7 days, oldest first; `day` is the reader's own date written as its UTC midnight, so show it in UTC.
   *  `read` is the streak's rule for a day read: any session, timed or not. */
  week: { day: number; read: boolean; minutes: number; pages: number }[];
}

export interface MyBookState {
  status: ShelfStatus | null;
  progressPct: number;
  progress: Record<string, unknown> | null;
  shelfIds: string[];
  startedAt: number | null;
  finishedAt: number | null;
  /** The reader's own copy of a book Foxing holds no text for: its pages when they are not the book's, how they read it, and an audiobook's length. */
  pageCountOverride: number | null;
  format: BookFormat | null;
  audioMinutes: number | null;
}

/**
 * PUT /library/:bookId/progress: where the reader is in a book Foxing holds no text for, said one way (a page, a percent, or the
 * minutes listened), and what changed about their copy. A null takes a value of the copy away.
 */
export interface LogProgressInput {
  page?: number;
  percent?: number;
  minutes?: number;
  /** In a book read on Foxing: the chapter the reader has come to, by its id. Its start becomes their place. */
  chapterId?: string;
  /** From a connected app: the reader went back on purpose. Without it, an app only moves their place forward. */
  back?: boolean;
  pageCountOverride?: number | null;
  format?: BookFormat | null;
  audioMinutes?: number | null;
}

/** GET /search/elsewhere: a book Foxing does not carry, as Open Library lists it. `key` is its work there ("OL27448W"). */
export interface ElsewhereBook {
  key: string;
  title: string;
  author: string;
  year: number | null;
  /** Open Library's number for its cover, shown from GET /search/elsewhere/cover/:id. */
  coverId: number | null;
  /** Its length in pages: the middle one of its editions. */
  pageCount: number | null;
  /** The ISBN the search was for, sent back when the book is shelved so it is kept with the book. */
  isbn13?: string;
  /** Foxing holds this book, under another edition's ISBN than the one searched for: its address here. */
  slug?: string;
}

/** One book from a reader's Goodreads or StoryGraph file. */
export interface ImportShelfRow {
  title: string;
  author: string;
  /** As the file writes it, 10 or 13 characters; the server checks it. */
  isbn?: string;
  /** The length of the reader's own copy. */
  pageCount?: number;
  format?: BookFormat;
  status: ShelfStatus;
  /** The day it was finished, when the file says. */
  finishedAt?: number;
  /** 1 to 10 halves of a star. */
  ratingHalf?: number;
  review?: string;
}

/** The most books Foxing does not carry that one reader may import: far past any real shelf. */
export const IMPORT_LIMIT = 10_000;

/** POST /library/import: what became of the rows sent. */
export interface ImportShelfResult {
  /** How many of the rows sent were dealt with. Fewer than were sent when the rest need more lookups than one request makes: send from there. */
  done: number;
  /** Shelved as a book Foxing has the text of. */
  matched: number;
  /** Shelved as a book every reader shares, with its details from Open Library and nothing to read. */
  found: number;
  /** Shelved as the reader's own entry, a title and an author: no shared book was found for it. */
  kept: number;
  /** Already on the reader's shelf, and left as it was. */
  already: number;
  /** Not taken: the title or author is not allowed. */
  skipped: number;
  /** Not taken: the reader is at IMPORT_LIMIT. */
  full: number;
  /** Want-to-read books put on the club's want list, when the import named a club. */
  club: number;
}
