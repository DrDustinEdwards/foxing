// Book clubs. A club is a standing group that reads one book after another: each book is a read that belongs to the club, and the
// club's members get a seat in it. A club's own seats, talk, polls and people use the read routes with the club's id
// (`/reads/:id/join`, `/reads/:id/threads`, `/reads/:id/people` and the rest); only what is the club's alone is here.
import type { BuyLink, GenreSlug } from "./catalog";
import type { BookRef, ProfileSummary } from "./common";
import type {
  CreateReadInput,
  MySeat,
  ReadCard,
  ReadPageChapter,
  ReadPeoplePage,
  ReadRef,
  ReadPrice,
  SetPrice,
} from "./reads";
import type { ReadMeeting, ReadNote, ReadPoll, ReadPostItem, ReadThreadsPage } from "./talk";

/** The club a read belongs to. */
export interface BookClubRef {
  id: string;
  slug: string | null;
  name: string;
}

/** Start a discussion, start a poll, schedule a meeting. */
export const CLUB_MEMBER_CAN = ["post", "poll", "schedule"] as const;
export type ClubMemberCan = (typeof CLUB_MEMBER_CAN)[number];

/** A club in a list. */
export interface BookClubCard extends BookClubRef {
  about: string | null;
  coverUrl: string | null;
  visibility: "public" | "private";
  /** Joining asks the club's leader first. */
  memberApproval: boolean;
  leader: ProfileSummary | null;
  memberCount: number;
  canJoin: boolean;
  /** Every place is taken: joining puts the person on the waiting list. */
  full: boolean;
  goalBooks: number | null;
  /** For adults: joining asks for the 18 or older confirmation, and so does each of the club's reads. */
  adultsOnly: boolean;
  /** What every member may do; the rest is the leaders' alone. */
  memberCan: ClubMemberCan[];
  /** The kinds of book the club reads, as genre slugs (`GENRES`); it is found by them. */
  genres: GenreSlug[];
  /** The club's dues: once, or each month or year. Null: joining is free. */
  price: ReadPrice | null;
  /** What the club is reading now, newest first; empty between books. */
  reading: ReadCard[];
  /** Foxing has checked who runs the club: a bookshop, a library, a charity. Only then does the club show its own links. */
  isVerified: boolean;
  /** The club's own site and shop. Null until the club is verified. */
  websiteUrl: string | null;
  shopUrl: string | null;
}

/** Where to get one of the books a club is reading: the club's own shop first, then the shops and a library search. */
export interface ClubBookLinks {
  bookId: string;
  title: string;
  links: BuyLink[];
}

export type MyBookClubCard = BookClubCard & { seat: Pick<MySeat, "role" | "status"> };

export interface ClosedClub {
  id: string;
  name: string;
  /** After this it is cleared for good. */
  restoreBy: number;
}

/** The people the reader follows who have a place in it. */
export interface WithFriends {
  friends: ProfileSummary[];
}

/** Suggested to one reader: what is reading a book on their shelf, and what the people they follow are in. Never one they are in. */
export interface ForYou<Card> {
  shelf: Card[];
  friends: (Card & WithFriends)[];
}

/**
 * GET /books/:id/together: how many other readers started the book in the last seven days, and this week's open read of it, if there
 * is one with a seat left. POST joins that read, or starts it.
 */
export interface ReadTogether {
  started: number;
  read: ReadCard | null;
  /** The reader already has a seat in `read`. */
  mine: boolean;
}

/** GET /clubs/mine, GET /clubs and GET /clubs/closed together. */
export interface BookClubsIndex {
  mine: MyBookClubCard[];
  discover: BookClubCard[];
  /** Clubs the reader closed and can still bring back. */
  closed: ClosedClub[];
}

/** GET /clubs/:idOrSlug without a place in the club: its name, about, leader and what it is reading, and nothing else. */
export interface BookClubPublicPage {
  view: "public";
  club: BookClubCard;
  /** The viewer's requested, invited or ended place. */
  seat: MySeat | null;
  getTheBook: ClubBookLinks[];
}

/** GET /clubs/:idOrSlug for a member. */
export interface BookClubMemberPage extends ReadThreadsPage {
  view: "member";
  club: BookClubCard;
  /** Whether the club can be given money: its leader can be paid. */
  takesMoney: boolean;
  seat: MySeat;
  getTheBook: ClubBookLinks[];
  /** The club's finished reads, newest first. */
  readBefore: ReadCard[];
  /** The first page of members; the rest is GET /reads/:id/people with the club's id. */
  people: ReadPeoplePage;
  /** The next book is chosen by a poll here. */
  polls: ReadPoll[];
  meetings: ReadMeeting[];
  /** Null to members who do not run the club. */
  leading: {
    rules: string | null;
    welcome: string | null;
    joinQuestions: string[];
    joinCode: string | null;
    waiting: number;
    /** What the leader typed, shown or not. */
    websiteUrl: string | null;
    shopUrl: string | null;
    /** Reads the club's leaders have started and not yet published. */
    drafts: ReadCard[];
  } | null;
}

export type BookClubPage = BookClubPublicPage | BookClubMemberPage;

/** A book on the club's "Books we want to read" list. */
export interface WantedBook {
  book: BookRef;
  /** Why the club should read it, in the words of whoever put it there. */
  pitch: string | null;
  addedBy: ProfileSummary | null;
  /** The viewer put it there, or runs the club. */
  canRemove: boolean;
}

/** A book the club has not read that fits what its members read. */
interface SuggestedForClub {
  book: BookRef;
  reason: string;
}

/** A book the club finished. */
export interface ClubRecordBook {
  read: { id: string; slug: string | null };
  book: BookRef;
  finishedAt: number | null;
  /** The ratings members shared with that read; null when nobody did. */
  averageHalf: number | null;
  ratings: number;
}

export interface ClubComingUp {
  /** A meeting, a book's first day, or its last chapter. */
  kind: "meeting" | "start" | "end";
  at: number;
  title: string;
  /** The read's address part for "start" and "end". */
  readSlug: string | null;
}

/** GET /clubs/:id/shelf, for a member: what the club wants to read, what it has read, and what is ahead. */
export interface ClubShelf {
  want: WantedBook[];
  suggestions: SuggestedForClub[];
  /** Finished books, newest first, and the three its members rated best. */
  record: { books: ClubRecordBook[]; best: ClubRecordBook[]; comments: number; meetings: number };
  /** "Our goal: 12 books this year", counted from the club's finished reads. Null when the club set none. */
  goal: { books: number; finished: number; year: number } | null;
  /** The next twelve months, soonest first. */
  comingUp: ClubComingUp[];
}

export interface AddWantedInput {
  bookId: string;
  pitch?: string;
}

export interface CreateBookClubInput {
  name: string;
  about?: string;
  coverUrl?: string;
  visibility?: "public" | "private";
  memberApproval?: boolean;
  /** Books the club means to finish this year. */
  goalBooks?: number;
  adultsOnly?: boolean;
  memberCan?: ClubMemberCan[];
  /** Shown before joining, and agreed to by joining. */
  rules?: string;
  /** Shown once to a new member. */
  welcome?: string;
  /** Up to three genre slugs the club is found by. */
  genres?: GenreSlug[];
  /** Asked of a person who joins; the answers go to the leaders. Up to five. */
  joinQuestions?: string[];
  price?: SetPrice<"once" | "monthly" | "yearly">;
}

/** Null clears a field. */
export type UpdateBookClubInput = Partial<
  Omit<CreateBookClubInput, "about" | "coverUrl" | "goalBooks" | "rules" | "welcome" | "price">
> & {
  rules?: string | null;
  welcome?: string | null;
  about?: string | null;
  coverUrl?: string | null;
  goalBooks?: number | null;
  price?: SetPrice<"once" | "monthly" | "yearly"> | null;
  websiteUrl?: string | null;
  shopUrl?: string | null;
};

/**
 * "Pick our next book": a read inside the club, led by whoever starts it. Left out, the title is the book's, the time zone the
 * club's, and the read is free and self-paced; a schedule and a price are optional. Every member gets a seat, and the mark for adults is the club's, so a seat limit or that mark sent here is refused.
 */
export type StartClubReadInput = Partial<
  Omit<CreateReadInput, "bookId" | "visibility" | "seatLimit" | "adultsOnly">
> & {
  bookId: string;
  /** The closed poll this book won, so the poll shows what it started. */
  fromPollId?: string;
};

/** A read's own copy of its book: everyone's shared notes, chapter by chapter, as far as this reader has read. */
export interface ReadKeepsake {
  read: { id: string; slug: string | null; title: string };
  book: BookRef;
  chapters: { chapterId: string; title: string; notes: ReadNote[] }[];
  /** Chapters whose notes are still closed to this reader. */
  closed: number;
  /** The people whose notes are in it, by name. */
  people: string[];
}

/** A book club's year: what it read, how much it met and talked, and what stood out. Nobody is ranked. */
export interface ClubYear {
  club: { id: string; slug: string | null; name: string };
  year: number;
  /** The year it is where the club is: there is none after it. */
  thisYear: number;
  /** The year the club was made: there is none before it. */
  firstYear: number;
  books: { read: ReadRef; book: BookRef; finished: boolean }[];
  members: number;
  meetings: number;
  posts: number;
  notes: number;
  /** The chapter whose thread drew the most posts. */
  mostArgued: {
    readId: string;
    chapterId: string;
    chapterTitle: string;
    bookTitle: string;
    posts: number;
  } | null;
  longestThread: { id: string; title: string; posts: number } | null;
  /** The shared quote with the most likes. `hidden` when it is in a chapter this reader has not finished. */
  bestQuote:
    | {
        hidden: false;
        quote: string;
        by: string;
        chapterTitle: string;
        bookTitle: string;
        likes: number;
      }
    | { hidden: true }
    | null;
}

/** One chapter a meeting discusses, as the gate shows it to this viewer. A part it holds back is null, never an empty list. */
export interface MeetingPrepChapter {
  chapter: ReadPageChapter;
  /** The leaders' shared notes in it, in book order. */
  leaderNotes: ReadNote[] | null;
  /** The members' shared notes in it, in book order: the first page; `moreNotes` says the chapter's own page has more notes or talk. */
  groupNotes: ReadNote[] | null;
  moreNotes: boolean;
  /** What was asked and said in the chapter's own talk: its top posts, oldest first. */
  talk: ReadPostItem[] | null;
}

/** Whose turn it is to host: the member who has hosted least, and of those the one whose last turn is longest ago. */
export interface NextHost {
  id: string;
  name: string;
  /** Meetings of this club they have hosted. */
  hosted: number;
}

/**
 * GET /meetings/:id/prep: the meeting's own page. It gathers what the members shared on the chapters it discusses, each chapter
 * open to the viewer only as far as they have read (the chapter's "Show me anyway" opens it), says how many are ready, and whose
 * turn it is to host.
 */
export interface MeetingPrep {
  meeting: ReadMeeting;
  /** The viewer leads where it is held, so a ticket's price is paid to them and never by them. */
  owner: boolean;
  /** Where the meeting is held: a book club's page or a read's. */
  place: { kind: "club" | "read"; slug: string; name: string };
  /** The read whose chapters it discusses, when the viewer has a seat in it. */
  read: { id: string; slug: string; title: string; bookId: string } | null;
  chapters: MeetingPrepChapter[];
  /** "7 of 10 have finished <the last chapter it discusses>". Counts only, never names. */
  ready: { finished: number; of: number; chapterTitle: string } | null;
  /** Offered while the meeting is ahead and has no host. */
  nextHost: NextHost | null;
}
