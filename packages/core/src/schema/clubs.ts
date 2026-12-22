// Invites are join_code links (no invite table); poll options + ballots are JSON (IRV computed in core); no denormalized counts.
// A club's current read may be a catalog OR community book.
import {
  integer,
  sqliteTable,
  text,
  index,
  primaryKey,
  uniqueIndex,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";
import { bool, cascadeFk, createdAt, idPk, json, ts, updatedAt } from "./_helpers";
import { user } from "./auth";
import { bookChapters, books } from "./catalog";

type Bookstore = Record<string, unknown>; // absorbs the 7 bookstore_* cols + hours
type Pace = { chaptersPerOpening: number; weekdays: number[] }; // ISO weekdays, 1 is Monday
type PollOption = { id: string; label: string; bookId?: string };

export const clubs = sqliteTable(
  "clubs",
  {
    id: idPk(),
    name: text("name").notNull(),
    slug: text("slug").unique(),
    description: text("description"),
    coverUrl: text("cover_url"),
    creatorId: cascadeFk("creator_id", () => user.id),
    currentBookId: text("current_book_id").references(() => books.id, { onDelete: "set null" }),
    clubType: text("club_type").notNull().default("reader"), // reader | bookstore
    visibility: text("visibility").notNull().default("public"), // public | private
    memberApproval: bool("member_approval").notNull().default(false),
    maxMembers: integer("max_members"),
    readingPace: text("reading_pace"),
    chaptersPerWeek: integer("chapters_per_week"),
    genreTags: json<string[]>("genre_tags"),
    joinCode: text("join_code"), // replaces per-row invite codes
    bookstore: json<Bookstore>("bookstore"),
    isVerified: bool("is_verified").notNull().default(false),
    verifiedAt: ts("verified_at"),
    verifiedBy: text("verified_by").references(() => user.id, { onDelete: "set null" }),
    timezone: text("timezone").notNull().default("UTC"),
    startsOn: text("starts_on"), // YYYY-MM-DD in timezone
    openTime: text("open_time").notNull().default("06:00"), // HH:MM in timezone
    pace: json<Pace>("pace"),
    selfPaced: bool("self_paced").notNull().default(false),
    adultsOnly: bool("adults_only").notNull().default(false), // the leader marked it for adults: joining asks for the 18-or-older confirm
    priceCents: integer("price_cents"), // null: free
    currency: text("currency"),
    priceKind: text("price_kind"), // once | monthly | group
    seatsPaid: integer("seats_paid").notNull().default(0), // a class: seats its payer has bought
    publishedAt: ts("published_at"),
    finishedAt: ts("finished_at"),
    cancelledAt: ts("cancelled_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("clubs_creator_idx").on(t.creatorId), index("clubs_join_code_idx").on(t.joinCode)],
);

export const clubMembers = sqliteTable(
  "club_members",
  {
    clubId: cascadeFk("club_id", () => clubs.id),
    userId: cascadeFk("user_id", () => user.id),
    status: text("status").notNull().default("active"),
    role: text("role").notNull().default("member"),
    joinedAt: ts("joined_at"),
    invitedBy: text("invited_by").references(() => user.id, { onDelete: "set null" }),
    requestedAt: ts("requested_at"),
    bannedAt: ts("banned_at"),
    bannedBy: text("banned_by").references(() => user.id, { onDelete: "set null" }),
    banReason: text("ban_reason"),
    mutedUntil: ts("muted_until"),
    mutedBy: text("muted_by").references(() => user.id, { onDelete: "set null" }),
    ownCopy: bool("own_copy").notNull().default(false),
    shareEmail: bool("share_email").notNull().default(false),
    shareEmailAt: ts("share_email_at"),
    payBy: ts("pay_by"), // until when an unpaid seat is held
  },
  (t) => [
    primaryKey({ columns: [t.clubId, t.userId] }),
    index("club_members_user_idx").on(t.userId),
  ],
);

export const clubThreads = sqliteTable(
  "club_threads",
  {
    id: idPk(),
    clubId: cascadeFk("club_id", () => clubs.id),
    bookId: text("book_id").references(() => books.id, { onDelete: "set null" }),
    authorId: cascadeFk("author_id", () => user.id),
    type: text("type").notNull().default("discussion"), // discussion | announcement
    title: text("title").notNull(),
    chapter: text("chapter"),
    chapterId: text("chapter_id").references(() => bookChapters.id, { onDelete: "set null" }), // a chapter's own thread
    isPinned: bool("is_pinned").notNull().default(false),
    isAiStarter: bool("is_ai_starter").notNull().default(false), // AI-generated ONLY
    hasSpoilers: bool("has_spoilers").notNull().default(false),
    expiresAt: ts("expires_at"),
    isRemoved: bool("is_removed").notNull().default(false),
    removedBy: text("removed_by").references(() => user.id, { onDelete: "set null" }),
    removedAt: ts("removed_at"),
    removedReason: text("removed_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("club_threads_club_idx").on(t.clubId),
    uniqueIndex("club_threads_chapter_uq").on(t.chapterId, t.clubId),
  ],
);

// The chapters of a read, with each one's opening time, intro and thread.
export const readChapters = sqliteTable(
  "read_chapters",
  {
    clubId: cascadeFk("club_id", () => clubs.id),
    chapterId: cascadeFk("chapter_id", () => bookChapters.id),
    position: integer("position").notNull(),
    opensAt: ts("opens_at"), // null: not dated yet
    intro: text("intro"),
    threadId: text("thread_id").references(() => clubThreads.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.clubId, t.chapterId] }),
    index("read_chapters_chapter_idx").on(t.chapterId),
    index("read_chapters_opens_idx").on(t.opensAt),
    uniqueIndex("read_chapters_thread_uq").on(t.threadId),
  ],
);

export const clubPosts = sqliteTable(
  "club_posts",
  {
    id: idPk(),
    threadId: cascadeFk("thread_id", () => clubThreads.id),
    parentPostId: text("parent_post_id").references((): AnySQLiteColumn => clubPosts.id, {
      onDelete: "cascade",
    }),
    authorId: cascadeFk("author_id", () => user.id),
    content: text("content").notNull(),
    hasSpoiler: bool("has_spoiler").notNull().default(false),
    isEdited: bool("is_edited").notNull().default(false),
    isPinned: bool("is_pinned").notNull().default(false),
    isRemoved: bool("is_removed").notNull().default(false),
    removedAt: ts("removed_at"),
    removedBy: text("removed_by").references(() => user.id, { onDelete: "set null" }),
    removedReason: text("removed_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("club_posts_thread_idx").on(t.threadId)],
);

export const clubPolls = sqliteTable(
  "club_polls",
  {
    id: idPk(),
    clubId: cascadeFk("club_id", () => clubs.id),
    createdBy: cascadeFk("created_by", () => user.id),
    title: text("title").notNull(),
    description: text("description"),
    pollType: text("poll_type").notNull().default("single"), // single | irv
    options: json<PollOption[]>("options").notNull(),
    closesAt: ts("closes_at"),
    isClosed: bool("is_closed").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("club_polls_club_idx").on(t.clubId)],
);

export const clubPollVotes = sqliteTable(
  "club_poll_votes",
  {
    pollId: cascadeFk("poll_id", () => clubPolls.id),
    userId: cascadeFk("user_id", () => user.id),
    ranks: json<string[]>("ranks").notNull(), // ordered option ids; single-choice = length 1
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.pollId, t.userId] })],
);

export const clubMeetings = sqliteTable(
  "club_meetings",
  {
    id: idPk(),
    clubId: cascadeFk("club_id", () => clubs.id),
    createdBy: cascadeFk("created_by", () => user.id),
    title: text("title").notNull(),
    description: text("description"),
    bookId: text("book_id").references(() => books.id, { onDelete: "set null" }),
    meetingDate: ts("meeting_date").notNull(),
    endDate: ts("end_date"),
    meetingType: text("meeting_type").notNull().default("virtual"),
    kind: text("kind").notNull().default("meeting"), // meeting | reading_hour | writing_hour
    // A Foxing video room (domain/video-rooms.ts) instead of a link. `roomId` is the video service's id for it, set when the
    // host opens the room; nobody is let in before `roomOpenedAt` or after `roomClosedAt`.
    videoRoom: bool("video_room").notNull().default(false),
    roomId: text("room_id"),
    roomOpenedAt: ts("room_opened_at"),
    roomClosedAt: ts("room_closed_at"),
    locationName: text("location_name"),
    locationAddress: text("location_address"),
    locationUrl: text("location_url"),
    isRecurring: bool("is_recurring").notNull().default(false),
    recurrenceRule: text("recurrence_rule"),
    rsvpLimit: integer("rsvp_limit"),
    isCancelled: bool("is_cancelled").notNull().default(false),
    cancelledAt: ts("cancelled_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("club_meetings_club_idx").on(t.clubId)],
);

export const clubMeetingRsvps = sqliteTable(
  "club_meeting_rsvps",
  {
    meetingId: cascadeFk("meeting_id", () => clubMeetings.id),
    userId: cascadeFk("user_id", () => user.id),
    status: text("status").notNull(),
    roomParticipantId: text("room_participant_id"), // this person's place in the meeting's video room, once they have come in
    roomRemovedAt: ts("room_removed_at"), // the host put them out of this meeting's room: no way back in
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.meetingId, t.userId] })],
);

export const clubSchedule = sqliteTable(
  "club_schedule",
  {
    id: idPk(),
    clubId: cascadeFk("club_id", () => clubs.id),
    chapterName: text("chapter_name").notNull(),
    unlockDate: ts("unlock_date").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("club_schedule_club_idx").on(t.clubId)],
);

export const clubBooks = sqliteTable(
  "club_books",
  {
    id: idPk(),
    clubId: cascadeFk("club_id", () => clubs.id),
    bookId: cascadeFk("book_id", () => books.id),
    startedAt: ts("started_at"),
    finishedAt: ts("finished_at"),
  },
  (t) => [index("club_books_club_idx").on(t.clubId)],
);
