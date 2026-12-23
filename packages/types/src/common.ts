export type ShelfStatus = "want" | "reading" | "finished" | "paused" | "abandoned";

export type Visibility = "private" | "friends" | "public";

export type ReactionTarget =
  | "annotation"
  | "club_post"
  | "club_thread"
  | "diary_entry"
  | "reading_list"
  | "journal_post";

export type ReportTarget =
  | "club_post"
  | "club_thread"
  | "annotation"
  | "profile"
  | "book_review"
  | "reader_list"
  | "ai_answer"
  | "read"
  | "video_call"
  | "message";
export type ReportReason = "spam" | "harassment" | "hate" | "sexual" | "child_safety" | "other";

export type AnnotationType = "highlight" | "note" | "bookmark" | "comment" | "commonplace";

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
  readable: boolean;
}

export interface BookRef {
  id: string;
  slug: string;
  title: string;
  author: string;
  coverUrl: string | null;
}

/** `<ms>.<id>` of the last row, for `?cursor=`, or null on the last page. A page is 50 rows. */
export type NextCursor = string | null;
