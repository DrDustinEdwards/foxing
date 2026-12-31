export type ShelfStatus = "want" | "reading" | "finished" | "paused" | "abandoned";

/** What a reader's profile holds at most. */
export const PROFILE_MAX = { bio: 500, genres: 20, genre: 40 };

/** Who may see a reader's writing, as every screen names it. */
export const AUDIENCE_LABELS = {
  public: "Public",
  friends: "Close friends",
  private: "Only me",
} as const;

export const SHELF_LABELS: Record<ShelfStatus, string> = {
  want: "Want to read",
  reading: "Reading",
  finished: "Finished",
  paused: "Paused",
  abandoned: "Abandoned",
};

/** How a reader has a book Foxing holds no text for. */
export const BOOK_FORMATS = ["print", "ebook", "audiobook"] as const;
export type BookFormat = (typeof BOOK_FORMATS)[number];
export const FORMAT_LABELS: Record<BookFormat, string> = {
  print: "Paper",
  ebook: "Ebook",
  audiobook: "Audiobook",
};

export type Visibility = "private" | "friends" | "public";

export const REACTION_TARGETS = ["annotation", "club_post", "diary_entry", "reader_list"] as const;
export type ReactionTarget = (typeof REACTION_TARGETS)[number];

export const REPORT_TARGETS = [
  "club_post",
  "club_thread",
  "annotation",
  "profile",
  "book_review",
  "reader_list",
  "ai_answer", // a companion answer, reported by the reader it was written for
  "read", // the read itself: it is about its leader, so it goes to the admin alone
  "video_call", // a person in a meeting's video room; the id is "<meeting id>:<their user id>"
  "message", // a one-to-one message, reported by the reader it was sent to: it goes to the admin alone
] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];
export type ReportReason = "spam" | "harassment" | "hate" | "sexual" | "child_safety" | "other";

export interface ProfileSummary {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}

export interface BookCard {
  id: string;
  slug: string;
  title: string;
  author: string;
  authorSlug: string | null;
  coverUrl: string | null;
  publicationYear: number | null;
  yearLabel: string | null;
  readable: boolean;
}

export interface BookRef {
  id: string;
  slug: string;
  title: string;
  author: string;
  coverUrl: string | null;
}

/** An opaque string for `?cursor=`, or null on the last page. */
export type NextCursor = string | null;

/** The highlight colors, named so a highlight looks the same wherever it is opened. */
export const HIGHLIGHT_COLORS = [
  "amber",
  "auburn",
  "yellow",
  "sage",
  "cobalt",
  "crimson",
  "purple",
] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

/** The assistants a reader can connect to their account on /connect. */
export const CONNECTION_APPS = ["grok"] as const;
export type ConnectionApp = (typeof CONNECTION_APPS)[number];
export const CONNECTION_LABELS: Record<ConnectionApp, string> = { grok: "Grok" };

/** An assistant the reader connected, as Settings lists it. */
export interface Connection {
  id: string;
  name: string;
  /** It may add and change, not only look. */
  canWrite: boolean;
  createdAt: number;
  lastUsedAt: number | null;
}
