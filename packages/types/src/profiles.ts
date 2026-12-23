import type { BookCard, BookRef, NextCursor, ProfileSummary, Visibility } from "./common";

export type FeedRow =
  | {
      kind: "activity";
      id: string;
      type: string;
      actor: ProfileSummary | null;
      book: { id: string; title: string; slug: string; coverUrl: string | null } | null;
      data: Record<string, unknown>;
      createdAt: number;
    }
  | { kind: "follower"; id: string; actorLabel: string; createdAt: number };

export interface FeedPage {
  rows: FeedRow[];
  nextCursor: NextCursor;
}

export interface ProfileBook {
  bookId: string;
  title: string;
  author: string;
  slug: string;
  coverUrl: string | null;
}

export interface DiaryEntry {
  id: string;
  bookId: string;
  book: BookRef | null;
  ratingHalf: number | null;
  review: string | null;
  containsSpoilers: boolean;
  visibility: Visibility;
  logDate: number | null;
  /** The screen is holding it for a person to look at: only its writer is sent it, and sees it marked as waiting. */
  held?: boolean;
}

interface ListSummary {
  id: string;
  title: string;
  slug: string | null;
  description: string | null;
  isPublic: boolean;
}

export interface MyList {
  id: string;
  title: string;
  description: string | null;
  isPublic: boolean;
  bookCount: number;
  covers: string[];
}

interface ActivityItem {
  id: string;
  type: string;
  bookId: string | null;
  data: Record<string, unknown>;
  visibility: Visibility;
  createdAt: number;
}

export interface PublicProfile {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  bio: string | null;
  favoriteGenres: string[];
  createdAt: number | null;
}

/** A profile page. A non-public profile is only its identity, to all but its owner. */
export type ProfilePage =
  | {
      isPrivate: true;
      /** The id is what a report or a block names. */
      profile: {
        id: string;
        username: string;
        displayName: string | null;
        avatarUrl: string | null;
      };
    }
  | {
      isPrivate: false;
      /** The year it is where the reader is. */
      year: number;
      profile: PublicProfile;
      isOwner: boolean;
      isFollowing: boolean;
      /** They have a writer's page open at /writers/:username. */
      hasWriterPage: boolean;
      viewerHasAsCloseFriend: boolean;
      followerCount: number;
      followingCount: number;
      /** Null when the reader keeps their progress to themselves. */
      booksRead: number | null;
      highlightCount: number;
      publicShelves: { id: string; name: string; bookCount: number }[];
      finishedBooks: ProfileBook[];
      publicHighlights: {
        id: string;
        selectedText: string | null;
        bookTitle: string | null;
        bookSlug: string | null;
      }[];
      /** Empty when progress is private and the viewer is not the owner. */
      currentlyReading: (ProfileBook & { progressPct: number })[];
      diary: DiaryEntry[];
      lists: ListSummary[];
      activity: ActivityItem[];
    };

export type PeopleList = "following" | "followers" | "close";

/** GET /people?list=: one of the reader's lists of people, the latest first, a page at a time. */
export interface PeoplePage {
  people: (ProfileSummary & { isFollowing: boolean; isClose: boolean })[];
  total: number;
  nextCursor: NextCursor;
}

export interface ListPage {
  list: { id: string; title: string; description: string | null; isPublic: boolean };
  isOwner: boolean;
  owner: ProfileSummary | null;
  likeCount: number;
  liked: boolean;
  books: { bookId: string; note: string | null; position: number; book: BookCard | null }[];
}

/** How a person is written wherever they are named. `nobody` stands for one whose account is gone, or who has no name yet. */
export const personName = (
  p: { displayName: string | null; username?: string | null } | null | undefined,
  nobody = "A reader",
) => p?.displayName ?? p?.username ?? nobody;

/** A username, lowercased: the forms and the server read this one. */
export const USERNAME_RE = /^[a-z0-9_]{3,30}$/;
