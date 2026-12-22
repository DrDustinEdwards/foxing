// Book clubs. A club is a standing group that reads one book after another: each book is a read that belongs to the club, and the
// club's members get a seat in it. A club's own seats, talk, polls and people use the read routes with the club's id
// (`/reads/:id/join`, `/reads/:id/threads`, `/reads/:id/people` and the rest); only what is the club's alone is here.
import type { ProfileSummary } from "./common";
import type { CreateReadInput, MySeat, ReadCard, ReadPeoplePage, ReadPrice } from "./reads";
import type { ReadMeeting, ReadPoll, ReadThreadItem } from "./talk";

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
  /** The club's dues: once, or each month or year. Null: joining is free. */
  price: ReadPrice | null;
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
  price?: ReadPrice;
}

/** Null clears a field. */
export type UpdateBookClubInput = Partial<
  Omit<CreateBookClubInput, "about" | "coverUrl" | "price">
> & {
  about?: string | null;
  coverUrl?: string | null;
  price?: ReadPrice | null;
};

/**
 * "Pick our next book": a read inside the club, led by whoever starts it. Left out, the title is the book's, the time zone the
 * club's, and the read is free and self-paced; a schedule, a seat limit and a price are all optional. Every member gets a seat.
 */
export type StartClubReadInput = Partial<Omit<CreateReadInput, "bookId" | "visibility">> & {
  bookId: string;
};
