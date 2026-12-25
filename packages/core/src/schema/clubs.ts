// Invites are join_code links (no invite table); poll options + ballots are JSON (IRV computed in core); no denormalized counts.
// A club's current read may be a catalog OR community book.
import type { GenreSlug } from "@foxing/types";
import { sql } from "drizzle-orm";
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
import { readingLists } from "./social";

type Pace = { chaptersPerOpening: number; weekdays: number[] }; // ISO weekdays, 1 is Monday
type PollOption = { id: string; label: string; bookId?: string; startsAt?: number };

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
    // A read that belongs to a book club points at the club's own row: a published row with no book. Null for a read on its own.
    clubId: text("club_id").references((): AnySQLiteColumn => clubs.id, { onDelete: "set null" }),
    visibility: text("visibility").notNull().default("public"), // public | private
    memberApproval: bool("member_approval").notNull().default(false),
    maxMembers: integer("max_members"),
    genreTags: json<GenreSlug[]>("genre_tags"),
    joinCode: text("join_code"), // replaces per-row invite codes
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
    priceKind: text("price_kind"), // once | monthly | yearly
    publishedAt: ts("published_at"),
    finishedAt: ts("finished_at"),
    cancelledAt: ts("cancelled_at"),
    // A book club's own (0049).
    welcome: text("welcome"), // shown once to a new member
    rules: text("rules"), // shown before joining; agreeing is club_members.rules_agreed_at
    joinQuestions: json<string[]>("join_questions"), // asked of a person who asks to join
    memberCan: json<string[]>("member_can"), // what every member may do; null is the club's defaults
    place: text("place"), // a town, for clubs that meet in person
    shopUrl: text("shop_url"),
    websiteUrl: text("website_url"),
    goalBooks: integer("goal_books"), // books this year
    fromPollId: text("from_poll_id").references((): AnySQLiteColumn => clubPolls.id, {
      onDelete: "set null",
    }), // a read: the poll that chose its book
    wantListId: text("want_list_id").references(() => readingLists.id, { onDelete: "set null" }), // the books the club wants to read
    deletedAt: ts("deleted_at"), // closed by its leader; restorable for 30 days
    isForum: bool("is_forum").notNull().default(false), // a book's open talk page: one row for each book, made on first need
    isWriter: bool("is_writer").notNull().default(false), // a writer's own page: members are its seats, and its chapters open to them (domain/writers.ts)
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("clubs_creator_idx").on(t.creatorId),
    index("clubs_join_code_idx").on(t.joinCode),
    index("clubs_club_idx").on(t.clubId),
    index("clubs_book_idx").on(t.currentBookId),
    uniqueIndex("clubs_forum_book_uq")
      .on(t.currentBookId)
      .where(sql`is_forum = 1`),
    uniqueIndex("clubs_writer_uq")
      .on(t.creatorId)
      .where(sql`is_writer = 1`),
    index("clubs_from_poll_idx")
      .on(t.fromPollId)
      .where(sql`from_poll_id IS NOT NULL`),
    index("clubs_want_list_idx")
      .on(t.wantListId)
      .where(sql`want_list_id IS NOT NULL`),
  ],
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
    joinAnswers: json<string[]>("join_answers"), // to clubs.join_questions, in order
    rulesAgreedAt: ts("rules_agreed_at"),
    notify: text("notify").notNull().default("all"), // all | replies | off
    seesMoney: bool("sees_money").notNull().default(false), // a co-leader who may see what the club earns
    seenAt: ts("seen_at"), // when the member last opened the group
    threadsSeen: json<Record<string, number>>("threads_seen"), // thread id to when they last read it
  },
  (t) => [
    primaryKey({ columns: [t.clubId, t.userId] }),
    index("club_members_user_idx").on(t.userId),
    index("club_members_pay_by_idx")
      .on(t.payBy)
      .where(sql`pay_by IS NOT NULL`),
  ],
);

export const clubThreads = sqliteTable(
  "club_threads",
  {
    id: idPk(),
    clubId: cascadeFk("club_id", () => clubs.id),
    bookId: text("book_id").references(() => books.id, { onDelete: "set null" }),
    authorId: cascadeFk("author_id", () => user.id),
    authorGone: bool("author_gone").notNull().default(false), // its writer deleted their account; author_id is the leader's
    type: text("type").notNull().default("discussion"), // discussion | announcement
    title: text("title").notNull(),
    chapterId: text("chapter_id").references(() => bookChapters.id, { onDelete: "set null" }), // a chapter's own thread
    meetingId: text("meeting_id").references((): AnySQLiteColumn => clubMeetings.id, {
      onDelete: "set null",
    }), // a meeting's own thread
    heldAt: ts("held_at"),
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
    uniqueIndex("club_threads_meeting_uq").on(t.meetingId),
    index("club_threads_author_idx").on(t.authorId),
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
    imageKey: text("image_key"), // one picture, in MEDIA
    heldAt: ts("held_at"), // the screen was unsure: its writer sees it, marked as waiting, until a person looks
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("club_posts_thread_idx").on(t.threadId),
    index("club_posts_author_idx").on(t.authorId),
    uniqueIndex("club_posts_image_key_uq")
      .on(t.imageKey)
      .where(sql`image_key IS NOT NULL`),
    index("club_posts_parent_idx")
      .on(t.parentPostId)
      .where(sql`parent_post_id IS NOT NULL`),
  ],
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
    maxChoices: integer("max_choices"), // "pick several": how many; null is one
    isClosed: bool("is_closed").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("club_polls_club_idx").on(t.clubId),
    index("club_polls_creator_idx").on(t.createdBy),
    index("club_polls_closes_idx")
      .on(t.closesAt)
      .where(sql`closes_at IS NOT NULL`),
  ],
);

export const clubPollVotes = sqliteTable(
  "club_poll_votes",
  {
    pollId: cascadeFk("poll_id", () => clubPolls.id),
    userId: cascadeFk("user_id", () => user.id),
    ranks: json<string[]>("ranks").notNull(), // ordered option ids; single-choice = length 1
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.pollId, t.userId] }),
    index("club_poll_votes_user_idx").on(t.userId),
  ],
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
    hostId: text("host_id").references(() => user.id, { onDelete: "set null" }), // may edit this meeting
    revision: integer("revision").notNull().default(0), // raised by each edit, so calendars update
    seriesId: text("series_id"), // the meetings of one repeat
    // What the meeting discusses: a read of the club and a run of its chapters.
    readId: text("read_id").references((): AnySQLiteColumn => clubs.id, { onDelete: "set null" }),
    fromChapterId: text("from_chapter_id").references(() => bookChapters.id, {
      onDelete: "set null",
    }),
    toChapterId: text("to_chapter_id").references(() => bookChapters.id, { onDelete: "set null" }),
    priceCents: integer("price_cents"), // null: free; a ticket
    costCents: integer("cost_cents"), // a cost the people coming share
    costNote: text("cost_note"), // what it was for
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("club_meetings_club_idx").on(t.clubId),
    index("club_meetings_series_idx").on(t.seriesId),
    index("club_meetings_date_idx").on(t.meetingDate),
    index("club_meetings_creator_idx").on(t.createdBy),
    index("club_meetings_host_idx")
      .on(t.hostId)
      .where(sql`host_id IS NOT NULL`),
    index("club_meetings_read_idx")
      .on(t.readId)
      .where(sql`read_id IS NOT NULL`),
  ],
);

export const clubMeetingRsvps = sqliteTable(
  "club_meeting_rsvps",
  {
    meetingId: cascadeFk("meeting_id", () => clubMeetings.id),
    userId: cascadeFk("user_id", () => user.id),
    status: text("status").notNull(),
    bringing: text("bringing"),
    attended: bool("attended"), // ticked by the host; leaders only
    roomParticipantId: text("room_participant_id"), // this person's place in the meeting's video room, once they have come in
    roomRemovedAt: ts("room_removed_at"), // the host put them out of this meeting's room: no way back in
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.meetingId, t.userId] }),
    index("club_meeting_rsvps_user_idx").on(t.userId),
  ],
);
