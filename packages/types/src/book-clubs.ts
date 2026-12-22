// Book clubs. A club is a standing group that reads one book after another: each book is a read that belongs to the club, and the
// club's members get a seat in it. A club's own seats, talk, polls and people use the read routes with the club's id
// (`/reads/:id/join`, `/reads/:id/threads`, `/reads/:id/people` and the rest); only what is the club's alone is here.
import type { BookRef, ProfileSummary } from "./common";
import type { CreateReadInput, MySeat, ReadCard, ReadPeoplePage } from "./reads";
import type { ReadMeeting, ReadNote, ReadPoll, ReadThreadItem } from "./talk";

/** The club a read belongs to. */
export interface BookClubRef {
  id: string;
  slug: string | null;
  name: string;
}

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
  /** What the club is reading now, newest first; empty between books. */
  reading: ReadCard[];
}

export type MyBookClubCard = BookClubCard & { seat: Pick<MySeat, "role" | "status"> };

/** GET /clubs/mine and GET /clubs together. */
export interface BookClubsIndex {
  mine: MyBookClubCard[];
  discover: BookClubCard[];
}

/** GET /clubs/:idOrSlug without a place in the club: its name, about, leader and what it is reading, and nothing else. */
export interface BookClubPublicPage {
  view: "public";
  club: BookClubCard;
  /** The viewer's requested, invited or ended place. */
  seat: MySeat | null;
}

/** GET /clubs/:idOrSlug for a member. */
export interface BookClubMemberPage {
  view: "member";
  club: BookClubCard;
  seat: MySeat;
  /** The club's finished reads, newest first. */
  readBefore: ReadCard[];
  /** The first page of members; the rest is GET /reads/:id/people with the club's id. */
  people: ReadPeoplePage;
  threads: ReadThreadItem[];
  /** The next book is chosen by a poll here. */
  polls: ReadPoll[];
  meetings: ReadMeeting[];
  /** Null to members who do not run the club. */
  leading: {
    joinCode: string | null;
    waiting: number;
    /** Reads the club's leaders have started and not yet published. */
    drafts: ReadCard[];
  } | null;
}

export type BookClubPage = BookClubPublicPage | BookClubMemberPage;

export interface CreateBookClubInput {
  name: string;
  about?: string;
  coverUrl?: string;
  visibility?: "public" | "private";
  memberApproval?: boolean;
}

/** Null clears a field. */
export type UpdateBookClubInput = Partial<Omit<CreateBookClubInput, "about" | "coverUrl">> & {
  about?: string | null;
  coverUrl?: string | null;
};

/**
 * "Pick our next book": a read inside the club, led by whoever starts it. Left out, the title is the book's, the time zone the
 * club's, and the read is free and self-paced; a schedule, a seat limit and a price are all optional. Every member gets a seat.
 */
export type StartClubReadInput = Partial<Omit<CreateReadInput, "bookId" | "visibility">> & {
  bookId: string;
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
  books: { read: { slug: string | null; title: string }; book: BookRef; finished: boolean }[];
  members: number;
  meetings: number;
  posts: number;
  notes: number;
  /** The chapter whose thread drew the most posts. */
  mostArgued: {
    readSlug: string | null;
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
