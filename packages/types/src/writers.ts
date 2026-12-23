// A writer's page: their releases, the membership that opens chapters as they come out, following, and the writers they recommend.
// Joining and paying are a read's own endpoints on the page's `id`.
import type { BookRef, ProfileSummary } from "./common";
import type { MySeat, ReadCard, ReadPrice } from "./reads";

export type WriterRef = ProfileSummary & { about: string | null };

export interface WriterChapter {
  chapterId: string;
  title: string;
  /** When it opens to members, and to everyone; null for never, or not decided. */
  opensAt: number | null;
  freeAt: number | null;
  /** Whether this viewer may read it now. */
  isOpen: boolean;
}

/** A release on its writer's page. Its text opens at /read/:slug. */
export interface WriterBook {
  book: BookRef;
  description: string | null;
  freeChapters: number;
  freeAfterDays: number | null;
  openToClubs: boolean;
  /** The finished ebook's price; null when it is not for sale. */
  price: ReadPrice | null;
  /** Whether this viewer bought it. */
  isBought: boolean;
  chapters: WriterChapter[];
}

/** GET /writers/:username. */
export interface WriterPage {
  /** What POST /reads/:id/join and /checkout take. */
  id: string;
  writer: ProfileSummary;
  about: string | null;
  adultsOnly: boolean;
  isOpen: boolean;
  /** A month's membership; null when the writer offers none. */
  price: ReadPrice | null;
  /** The writer can be paid, so a reader can send them money (POST /reads/:id/give). */
  takesSupport: boolean;
  books: WriterBook[];
  /** The reads this writer leads of their own books: a seat in one, or the finished book. */
  reads: ReadCard[];
  recommends: WriterRef[];
  viewer: {
    isOwner: boolean;
    isFollowing: boolean;
    sharesEmail: boolean;
    adult: boolean;
    seat: MySeat | null;
  };
}

/** GET /writers/at/:pageId?chapter=: where a link that names a writer's page as a read leads, such as a notification's. */
export interface WriterAt {
  username: string;
  /** The book the chapter is in; null when no chapter of this writer's was asked for. */
  bookId: string | null;
}

/** A release in the lists of new and rising ones. */
export interface WriterRelease {
  book: BookRef;
  writer: ProfileSummary;
  description: string | null;
  firstOpenedAt: number;
  lastOpenedAt: number;
}

/** GET /writers. Rising counts, over 14 days, the readers who finished one of its chapters and the writer's new followers. */
export interface WritersIndex {
  newest: WriterRelease[];
  rising: WriterRelease[];
}

/** GET /writers/me: `page` is null until the writer has made one. */
export interface MyWriterPage {
  page: {
    id: string;
    about: string | null;
    adultsOnly: boolean;
    isOpen: boolean;
    price: ReadPrice | null;
    members: number;
    followers: number;
  } | null;
  recommends: WriterRef[];
}

export interface WriterPageInput {
  about: string | null;
  adultsOnly: boolean;
  isOpen: boolean;
  price: { cents: number } | null;
}

/** PUT /releases/:id/page. */
export interface ReleasePageInput {
  freeChapters: number;
  /** Days after a chapter opens to members until it is free; 0 with them, null never. */
  freeAfterDays: number | null;
  /** The finished ebook, once every chapter is ready; null when it is not for sale. */
  priceCents: number | null;
  chapters: { chapterId: string; opensAt: number | null }[];
}

/** GET /books/:id/writer: what the reader offers at the end of a chapter of a release on a writer's page. */
export interface AfterChapter {
  writer: ProfileSummary;
  isFollowing: boolean;
  isMember: boolean;
  hasMembership: boolean;
  /** The finished book is for sale and this viewer does not have it. */
  canBuy: boolean;
  recommends: WriterRef[];
}
