// The rebuild's wire shapes: chapters, reads and seats. Notes and talk are in talk.ts; money, releases and the rest in services.ts. CONTRACT.md
// beside src/ says which endpoint and hook uses each. What a viewer may not see is left out, never sent with a flag. Money is integer cents.
import type { BookClubRef } from "./book-clubs";
import type { BuyLink } from "./catalog";
import type { ClubRole } from "./clubs";
import type { BookRef, NextCursor, ProfileSummary } from "./common";
import type { Order } from "./services";
import type { ReadMeeting, ReadPoll, ReadThreadItem } from "./talk";

/** The `code` of a refusal the screens act on; any other code only shows its `detail`. */
export type ReadErrorCode =
  | "adult_required"
  | "ai_not_allowed"
  | "chapter_closed"
  | "chapter_in_use"
  | "file_preparing"
  /** The word filter refused shared writing; `detail` says why and links the terms. */
  | "not_allowed"
  | "payment_required"
  | "payouts_required"
  | "plus_required"
  | "public_not_allowed"
  | "quota"
  | "read_full"
  | "seat_required"
  | "text_refused";

// Chapters

export type ReadBookKind = "classic" | "release" | "listing";

/** GET /books/:id/chapters. Ids never change; the order of the list is the order of the book. */
export interface BookChapter {
  id: string;
  title: string;
  /** Null when Foxing has no text for the book (a listing). */
  href: string | null;
  fragment: string | null;
  /** Where the chapter starts inside its file, 0 to 1. */
  startProgression: number;
  isBody: boolean;
  status: "draft" | "ready";
  contentVersion: number;
}

export interface BookChapters {
  bookId: string;
  chapters: BookChapter[];
  /** A release: its chapter files hold no heading, so the reader draws each chapter's `title` above its text. */
  drawTitles: boolean;
  /** The viewer typed this listing's list, or owns this release or upload. */
  canEdit: boolean;
}

/** The whole list in order: a row with an id is renamed or moved, one without is new, a missing one is deleted. */
export interface SetBookChaptersInput {
  chapters: { id?: string; title: string; isBody?: boolean }[];
}

export interface MergeChapterInput {
  /** The neighbor that takes this chapter's notes, posts and reader records. */
  intoChapterId: string;
}

/** The viewer's record of a chapter on their current trip through the book. */
export interface ReaderChapter {
  chapterId: string;
  reachedAt: number | null;
  finishedAt: number | null;
  /** "Show me anyway". It never counts as finished. */
  revealedAt: number | null;
}

export interface FinishChapterInput {
  /** "Mark earlier chapters done too". */
  includeEarlier?: boolean;
}

/** PUT /books/:id/progress: the shelf bar, and every chapter this position reached or finished. */
export interface SaveProgressResult {
  progressPct: number;
  chapters: ReaderChapter[];
}

export interface ListingItem {
  book: BookRef;
  chapterCount: number;
  addedBy: ProfileSummary | null;
}

export interface CreateListingInput {
  title: string;
  author: string;
  isbn13?: string;
  coverUrl?: string;
  chapters: { title: string }[];
}

// Reads

/** Worked out from the read's dates, never stored. */
export type ReadState = "draft" | "open" | "running" | "finished" | "cancelled"; // codespell:ignore

export interface ReadPrice {
  cents: number;
  currency: string;
  /** "group" is a class: the leader or their school pays once for a block of seats, and readers join free. */
  /** "yearly" is a club's dues only. "share" is on an order alone: one person's part of a meeting's cost. */
  kind: "once" | "monthly" | "yearly" | "group";
}

export interface ReadPace {
  chaptersPerOpening: number;
  /** ISO weekdays that open chapters: 1 is Monday, 7 is Sunday. */
  weekdays: number[];
}

export interface ReadRef {
  id: string;
  slug: string | null;
  title: string;
  /** Only on a book's forum: the book its pages live under. */
  bookSlug?: string;
}

/** A read in a list. */
export interface ReadCard extends ReadRef {
  about: string | null;
  coverUrl: string | null;
  visibility: "public" | "private";
  isVerified: boolean;
  state: ReadState;
  leader: ProfileSummary | null;
  book: BookRef | null;
  bookKind: ReadBookKind | null;
  selfPaced: boolean;
  /** The leader marked the read for adults: joining it needs the 18-or-older confirm (`adult_required` without it). */
  adultsOnly: boolean;
  startsOn: string | null;
  /** Null for a free read. */
  price: ReadPrice | null;
  seatsTaken: number;
  canJoin: boolean;
  /** It takes readers but every seat is taken: joining puts the person on the waiting list. */
  full: boolean;
  /** The book club the read belongs to: its members get a seat, and nobody else joins. Null for a read on its own. */
  club: BookClubRef | null;
}

export type MyReadCard = ReadCard & { seat: Pick<MySeat, "role" | "status"> };

/** GET /reads: the one search over listed reads. */
export interface ReadsQuery {
  /** Words in the read's title, or in its book's title or author. */
  q?: string;
  /** A genre slug: reads whose book is of that genre. */
  genre?: string;
  state?: "open" | "running" | "finished";
  bookId?: string;
  /** Leaves out paid reads, for a phone whose store country may not show a price. */
  freeOnly?: boolean;
  cursor?: string;
}

export interface ReadsPage {
  reads: ReadCard[];
  nextCursor: NextCursor;
}

export interface ReadsIndex {
  mine: MyReadCard[];
  discover: ReadsPage;
}

/** The read as its seats see it. */
export interface ReadInfo extends ReadCard {
  memberApproval: boolean;
  /** Asked of a person who joins; their answers go to the leaders. */
  joinQuestions: string[];
  /** Shown before joining, and agreed to by joining. */
  rules: string | null;
  /** Shown once to a person who has just got their seat. */
  welcome: string | null;
  seatLimit: number | null;
  timezone: string;
  /** HH:MM in the read's timezone. */
  openTime: string;
  pace: ReadPace | null;
  /** Where to buy a copy, for a listing. */
  buys: BuyLink[];
  createdAt: number;
  publishedAt: number | null;
  finishedAt: number | null;
  cancelledAt: number | null; // codespell:ignore
}

/** The gate's four answers for one viewer and one chapter. */
export interface GateAnswers {
  /** The chapter's text. Always true for a classic, whose text is public. */
  text: boolean;
  /** The intro and the leaders' notes. */
  guidance: boolean;
  /** The group's notes, and the chapter's thread and posts. */
  group: boolean;
  /** Shared notes and posts. */
  write: boolean;
}

/** A chapter's title and date: all a person without a seat sees of it. */
export interface PublicReadChapter {
  chapterId: string;
  title: string;
  /** Null when it has no date yet. */
  opensAt: number | null;
}

export interface ReadChapterItem extends PublicReadChapter, ReaderChapter {
  isOpen: boolean;
  gate: GateAnswers;
}

/** A chapter on the read's own page, with what the group has done in it. */
export interface ReadPageChapter extends ReadChapterItem {
  /** Seats that have finished it: "6 of 9 have finished". */
  finishedCount: number;
  /** Posts and shared notes in its talk that the viewer cannot see yet ("7 comments waiting"); 0 once its talk is open to them. */
  waiting: number;
}

/** GET /join/:code, and all that GET /reads/:idOrSlug says of a read to a person without a seat. */
export interface JoinPreview {
  read: ReadCard;
  chapters: PublicReadChapter[];
  /** Joining asks the leader first. */
  memberApproval: boolean;
  buys: BuyLink[];
}

/** GET /reads/:idOrSlug without an active seat, signed in or not. */
export interface ReadPublicPage extends JoinPreview {
  view: "public";
  /** The viewer's requested, invited, unpaid or ended seat. */
  seat: MySeat | null;
}

/** GET /reads/:idOrSlug with an active or past-due seat. */
export interface ReadSeatPage {
  view: "seat";
  read: ReadInfo;
  chapters: ReadPageChapter[];
  seat: MySeat;
  /** Chapters in a row finished within 48 hours of opening; null when self-paced. */
  streak: number | null;
  threads: ReadThreadItem[];
  polls: ReadPoll[];
  meetings: ReadMeeting[];
  /** Null to readers. */
  leading: ReadLeading | null;
}

export type ReadPage = ReadPublicPage | ReadSeatPage;

/** What the read's page adds for the leader and co-leaders. */
export interface ReadLeading {
  joinCode: string | null;
  waiting: number;
  openReports: number;
  chapters: {
    chapterId: string;
    hasIntro: boolean;
    /** Release chapters only: the text is ready to open. */
    isReady: boolean;
    finishedCount: number;
  }[];
  /** What publishing still needs; empty when it can be published. */
  publishNeeds: ("book" | "chapters" | "payouts" | "adult" | "not_in_select")[];
}

export interface CreateReadInput {
  title: string;
  about?: string;
  coverUrl?: string;
  bookId?: string;
  visibility?: "public" | "private";
  memberApproval?: boolean;
  seatLimit?: number;
  timezone: string;
  startsOn?: string;
  openTime?: string;
  pace?: ReadPace;
  selfPaced?: boolean;
  adultsOnly?: boolean;
  price?: ReadPrice;
  joinQuestions?: string[];
  rules?: string;
  welcome?: string;
}

/** Null clears a field. The book cannot change once the read is published. */
export type UpdateReadInput = Partial<
  Omit<
    CreateReadInput,
    "about" | "coverUrl" | "seatLimit" | "startsOn" | "pace" | "price" | "rules" | "welcome"
  >
> & {
  rules?: string | null;
  welcome?: string | null;
  about?: string | null;
  coverUrl?: string | null;
  seatLimit?: number | null;
  startsOn?: string | null;
  pace?: ReadPace | null;
  price?: ReadPrice | null;
};

/** The chapters in the read, in book order. By pace, the server works out each date; an open chapter keeps its own. */
export type SetScheduleInput =
  | { chapterIds: string[] }
  | { chapters: { chapterId: string; opensAt: number | null }[] };

export interface UpdateReadChapterInput {
  intro?: string | null;
  opensAt?: number | null;
}

export interface PauseReadInput {
  /** Every unopened chapter moves by this many days. */
  days: number;
}

export interface HandOverReadInput {
  userId: string;
}

/** "Start the next read with these people". */
export interface NextReadInput {
  title: string;
  bookId?: string;
}

// Seats

export type SeatRole = ClubRole;

export type SeatStatus =
  | "invited"
  | "requested"
  | "waitlisted"
  | "pending_payment"
  | "active"
  | "past_due"
  | "ended"
  | "left"
  | "banned";

export interface MySeat {
  readId: string;
  role: SeatRole;
  status: SeatStatus;
  joinedAt: number | null;
  ownCopy: boolean;
  shareEmail: boolean;
  shareEmailAt: number | null;
  mutedUntil: number | null;
  /** The bell: what this group may tell the reader about. */
  notify: GroupBell;
  /** Until when an unpaid seat is held. */
  payBy: number | null;
  /** The order the reader pays for this seat with; null for a free seat and for one given to them. */
  order: Order | null;
  /** The leader has let this member see the earnings. */
  seesMoney: boolean;
}

/** Everything; only replies to the reader; or nothing but what touches their own seat and money. */
export type GroupBell = "all" | "replies" | "off";

export interface JoinReadInput {
  ownCopy?: boolean;
  notify?: GroupBell;
  /** Unticked unless the reader ticks it; refused without the 18 or older confirmation. */
  shareEmail?: boolean;
  /** To the leader's joining questions, in their order. */
  answers?: string[];
  /** Ticked on the join page when the read or club has rules. */
  agreeRules?: boolean;
}

/** GET /reads/:id/joining: what joining asks of a person, and, to a person with a seat, the leader's welcome. */
export interface JoinAsks {
  rules: string | null;
  questions: string[];
  /** Null to anyone without a seat. */
  welcome: string | null;
}

/** A `pending_payment` seat goes on to POST /reads/:id/checkout. */
export interface JoinResult {
  read: ReadRef;
  seat: MySeat;
}

/** A reader's place in a read, as another reader may see it. */
export interface SharedProgress {
  /** Chapters of the read finished, of how many. */
  finished: number;
  of: number;
  /** They put the book down. */
  stopped: boolean;
  /** This is not their first time through it. */
  again: boolean;
}

/** GET /reads/:id/ratings. */
export interface ReadRatings {
  /** The viewer's own latest rating of the book, in halves (1 to 10), and whether they shared it with this read. */
  mine: number | null;
  shared: boolean;
  /** The viewer has finished the book. */
  finished: boolean;
  /** How many readers shared a rating. */
  count: number;
  /** Null until the viewer has finished the book or asks to see. */
  open: {
    averageHalf: number | null;
    ratings: { person: ProfileSummary | null; ratingHalf: number }[];
  } | null;
}

export interface ShareRatingInput {
  /** In halves, 1 to 10. */
  ratingHalf: number;
  /** Let the read see it. */
  share: boolean;
}

export interface ReadPerson {
  userId: string;
  profile: ProfileSummary | null;
  role: SeatRole;
  joinedAt: number | null;
  /** Their place in the read: only of a person who shares their progress, and of the viewer. */
  progress?: SharedProgress;
  /** The leader and co-leaders only. */
  leading?: {
    status: SeatStatus;
    ownCopy: boolean;
    requestedAt: number | null;
    /** What they wrote to the leader's joining questions, each with its question. */
    answers: { question: string; answer: string }[];
    mutedUntil: number | null;
    bannedAt: number | null;
    banReason: string | null;
    chaptersFinished: number;
    lastFinishedAt: number | null;
    /** The leader has let this member see the earnings. */
    seesMoney: boolean;
  };
}

export interface ReadPeoplePage {
  people: ReadPerson[];
  nextCursor: NextCursor;
}

export interface BanSeatInput {
  reason?: string;
}

export interface MuteSeatInput {
  /** From now; 0 unmutes. */
  minutes: number;
}

export interface SetSeatRoleInput {
  role: Exclude<SeatRole, "owner">;
}

/** Current seats whose reader ticked the box. The leader only, never a co-leader. */
export interface ReadEmails {
  emails: {
    userId: string;
    name: string;
    email: string;
    sharedAt: number;
    joinedAt: number | null;
  }[];
}
