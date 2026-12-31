// The chapter page, notes, threads, polls and meetings of a read.
import type { ClubMeetingItem, ClubPollItem, MeetingKind, MeetingRepeat } from "./clubs";
import type { HighlightColor, BookRef, NextCursor, ProfileSummary } from "./common";
import type { Locator, PopularHighlight } from "./reader";
import type { ReadBookKind, ReadChapterItem, ReadRef } from "./reads";

/** `friends` is the writer's close friends, who see the note inside the book once they have reached its chapter. */
export type NoteVisibility = "private" | "friends" | "read" | "public";

export type NoteType = "highlight" | "note" | "bookmark" | "comment" | "commonplace";

/** Every note, everywhere: the reader's margin, the chapter page, the lists under Me. */
export interface ReadNote {
  id: string;
  type: NoteType;
  bookId: string | null;
  /** Null unless the note is shared with a read. */
  readId: string | null;
  chapterId: string | null;
  /** Null on a note typed from the reader's own copy. */
  locator: Locator | null;
  quote: string | null;
  body: string | null;
  color: string | null;
  visibility: NoteVisibility;
  parentId: string | null;
  isPinned: boolean;
  containsSpoilers: boolean;
  author: ProfileSummary | null;
  likeCount: number;
  likedByMe: boolean;
  replyCount: number;
  createdAt: number;
  updatedAt: number;
  /** The screen is holding it for a person to look at: only its writer is sent it, and sees it marked as waiting. */
  held?: boolean;
}

/** The one shape a note is saved with: POST /annotations, and the `annotation` payload of POST /sync. */
export interface SaveNoteInput {
  /** Made by the app, so a repeated send is the same note. */
  id: string;
  type: NoteType;
  bookId: string | null;
  /** Omitted takes the reader's default. */
  visibility?: NoteVisibility;
  /** Required for `read`, refused otherwise. */
  readId?: string;
  /** Only when there is no locator; otherwise the server works it out. */
  chapterId?: string;
  locator?: Locator | null;
  /** The selected text, or up to 300 typed characters without a locator. */
  quote?: string;
  body?: string;
  color?: HighlightColor;
  /** The note this replies to. */
  parentId?: string;
  containsSpoilers?: boolean;
  /** Commonplace from outside Foxing. */
  sourceTitle?: string;
}

export type UpdateNoteInput = Partial<
  Pick<ReadNote, "body" | "visibility" | "containsSpoilers"> & {
    color: HighlightColor;
    readId: string;
  }
>;

export interface SaveNoteResult {
  note: ReadNote;
  /** Set when a queued shared note was saved as private instead, never dropped. */
  keptPrivate:
    | "seat_ended"
    | "chapter_closed"
    | "not_allowed"
    | "unknown_visibility"
    /** They have not agreed yet to the check that reads what they share. */
    | "not_agreed"
    | null;
}

/** GET /books/:id/notes?read=&chapter=&cursor=: the reader's layers. `mine` and `popular` come with the first page only. */
export interface BookNotes {
  mine: ReadNote[];
  leader: ReadNote[];
  /** Notes from the chapters whose group talk is open to the viewer. */
  group: ReadNote[];
  /** Notes the viewer's close friends shared with their friends, in the chapters the viewer has reached. First page only. */
  friends: ReadNote[];
  /**
   * The read's chapters whose talk is open to the viewer: only there may they answer a note. Null when they may answer nowhere (no
   * read, a canceled one, or a leader muted them), and on every page after the first.
   */
  talk: string[] | null;
  /** Classics only. */
  popular: PopularHighlight[];
  nextCursor: NextCursor;
}

/** GET /annotations?types=: the reader's own notes across every book, newest first. */
export interface MyNotesPage {
  notes: (ReadNote & {
    book: BookRef | null;
    chapterTitle: string | null;
    sourceTitle: string | null;
  })[];
  nextCursor: NextCursor;
}

/** GET /reads/:id/chapters/:chapterId */
export interface ChapterPage {
  read: ReadRef & { book: BookRef; bookKind: ReadBookKind };
  chapter: ReadChapterItem;
  previousChapterId: string | null;
  nextChapterId: string | null;
  intro: string | null;
  mine: ReadNote[];
  /** Null until the chapter opens. */
  leaderNotes: ReadNote[] | null;
  /** In book order. Null until the viewer finishes the chapter or asks to see it; so is `thread`. */
  groupNotes: ReadNotesPage | null;
  thread: ReadThreadPage | null;
}

/** GET /reads/:id/chapters/:chapterId/notes?cursor=: further pages of the group's notes. */
export interface ReadNotesPage {
  notes: ReadNote[];
  nextCursor: NextCursor;
}

// Threads, posts, polls, meetings

export interface ReadThreadItem {
  id: string;
  title: string;
  type: "discussion" | "announcement";
  /** Set on a chapter's own thread, which has no author. */
  chapterId: string | null;
  /** A meeting's own thread, which only the leaders take down. */
  ofMeeting: boolean;
  isPinned: boolean;
  hasSpoilers: boolean;
  /** Null on a chapter's own thread, and where whoever started it has deleted their account. */
  author: ProfileSummary | null;
  postCount: number;
  /** Someone else has written here since the viewer last opened it. Always false without a seat. */
  unread: boolean;
  createdAt: number;
  /** The screen is holding it for a person to look at: only its writer is sent it, and sees it marked as waiting. */
  held?: boolean;
}

/** The reactions a post takes from anyone who can read it. */
export const POST_REACTIONS = ["like", "love", "laugh", "wow", "sad"] as const;
/** And the one the people leading its read give: "Good point". */
export const LEADER_REACTION = "good_point";
export type PostReaction = (typeof POST_REACTIONS)[number] | typeof LEADER_REACTION;
export interface PostReactionCount {
  kind: PostReaction;
  count: number;
  mine: boolean;
}

export interface ReadPostItem {
  id: string;
  parentPostId: string | null;
  content: string;
  hasSpoiler: boolean;
  isPinned: boolean;
  isEdited: boolean;
  /** It carries a picture: GET /posts/:id/photo, through the gate like the post. */
  hasPhoto: boolean;
  /** What the picture shows, in its poster's words; null when they wrote none. */
  imageAlt: string | null;
  author: ProfileSummary | null;
  /** Every kind given, the viewer's own marked. `likeCount` and `likedByMe` are its "like" alone. */
  reactions: PostReactionCount[];
  likeCount: number;
  likedByMe: boolean;
  createdAt: number;
  /** The screen is holding it for a person to look at: only its writer is sent it, and sees it marked as waiting. */
  held?: boolean;
}

/** General threads only; a chapter's thread is on its chapter page. */
export interface ReadThreadsPage {
  threads: ReadThreadItem[];
  nextCursor: NextCursor;
}

export interface ReadThreadPage {
  read: ReadRef;
  thread: ReadThreadItem;
  canWrite: boolean;
  /** When the leaders' mute on the viewer ends; null when they are not muted. */
  mutedUntil: number | null;
  posts: ReadPostItem[];
  nextCursor: NextCursor;
}

export interface CreateReadThreadInput {
  title: string;
  body?: string;
  /** An announcement tells everyone in the read; leaders only. */
  type?: ReadThreadItem["type"];
  hasSpoilers?: boolean;
}

export interface EditPostInput {
  content: string;
  hasSpoiler?: boolean;
}

export interface CreatePostInput {
  /** Made by the app, so a post sent again after a lost answer is one post. */
  id?: string;
  content: string;
  parentPostId?: string;
  hasSpoiler?: boolean;
  /** From POST /posts/photos. Refused in a book's forum. */
  imageKey?: string;
  /** What that picture shows, for readers who cannot see it. */
  imageAlt?: string;
}

/** DELETE of another person's note, post or thread by a leader. */
export interface RemoveInput {
  reason?: string;
}

export type ReadPoll = ClubPollItem;
export type ReadMeeting = ClubMeetingItem;

export interface CreatePollInput {
  title: string;
  description?: string;
  /** `single` when left out. */
  pollType?: ReadPoll["pollType"];
  /** Pick several: 2 or more, on a `single` poll only. */
  maxChoices?: number;
  options: Pick<ReadPoll["options"][number], "id" | "label" | "bookId" | "startsAt">[];
  closesAt?: number;
}

export interface MeetingFields {
  title: string;
  description: string | null;
  meetingDate: number;
  endDate: number | null;
  meetingType: "virtual" | "in_person" | "hybrid";
  locationName: string | null;
  locationAddress: string | null;
  locationUrl: string | null;
  rsvpLimit: number | null;
  hostId: string | null;
  /** The read whose chapters it discusses; a read's own meeting needs none. */
  discussesReadId: string | null;
  fromChapterId: string | null;
  toChapterId: string | null;
}
export type CreateMeetingInput = Pick<MeetingFields, "title" | "meetingDate"> &
  Partial<MeetingFields> & {
    repeat?: MeetingRepeat;
    kind?: MeetingKind;
    /** Hold it in a Foxing video room: private clubs only, and the person making it needs Plus. */
    videoRoom?: boolean;
  };
/** `following` also changes each later meeting of the same repeat. */
export type MeetingScope = "one" | "following";
export type UpdateMeetingInput = Partial<MeetingFields> & {
  scope?: MeetingScope;
  /** Moves it this many weeks on, at the same time of day where the club is. */
  weeksLater?: number;
};
/** What a meeting can discuss: a read and its chapters. */
export interface MeetingRead {
  id: string;
  title: string;
  chapters: { id: string; title: string }[];
}

/** What the server sends down a read's socket: ids only. Screens refetch through the gated API. */
export type ReadLiveMessage =
  | { t: "presence"; users: string[] }
  | { t: "thread"; threadId: string; chapterId: string | null }
  | { t: "post"; threadId: string; chapterId: string | null }
  | { t: "note"; chapterId: string }
  | { t: "tally"; pollId: string; tallies: Record<string, number>; closed?: boolean }
  | { t: "pong" };

/** A chapter of the book on its forum: its talk opens once the reader has got that far. */
export interface ForumChapter {
  chapterId: string;
  title: string;
  open: boolean;
  /** 0 while closed. */
  postCount: number;
}

/** GET /books/:id/forum: the book's open talk page. */
export interface BookForumPage extends ReadThreadsPage {
  forum: ReadRef & { bookSlug: string };
  canWrite: boolean;
  chapters: ForumChapter[];
}

/** The most choices a poll may have, in its form and at the server. */
export const MAX_POLL_OPTIONS = 20;
