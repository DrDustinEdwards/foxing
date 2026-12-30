// activity_events is written ONLY by the core event emitter on
// API write paths, which fixes web/mobile feed parity by construction.
import { sql } from "drizzle-orm";
import {
  integer,
  sqliteTable,
  text,
  index,
  primaryKey,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { clubs } from "./clubs";
import { bool, cascadeFk, createdAt, idPk, json, ts, updatedAt } from "./_helpers";
import { user } from "./auth";
import { books } from "./catalog";

export const follows = sqliteTable(
  "follows",
  {
    followerId: cascadeFk("follower_id", () => user.id),
    followingId: cascadeFk("following_id", () => user.id),
    shareEmail: bool("share_email").notNull().default(false), // the follower's own choice, for a writer's list
    shareEmailAt: ts("share_email_at"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.followerId, t.followingId] }),
    index("follows_following_idx").on(t.followingId),
  ],
);

/** The writers a writer sends readers to, at the end of a chapter and on their page. */
export const writerRecommendations = sqliteTable(
  "writer_recommendations",
  {
    writerId: cascadeFk("writer_id", () => user.id),
    recommendedId: cascadeFk("recommended_id", () => user.id),
    position: integer("position").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.writerId, t.recommendedId] }),
    index("writer_recommendations_recommended_idx").on(t.recommendedId),
  ],
);

export const closeFriends = sqliteTable(
  "close_friends",
  {
    userId: cascadeFk("user_id", () => user.id),
    friendId: cascadeFk("friend_id", () => user.id),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.friendId] }),
    index("close_friends_friend_idx").on(t.friendId),
  ],
);

export const blocks = sqliteTable(
  "blocks",
  {
    blockerId: cascadeFk("blocker_id", () => user.id),
    blockedId: cascadeFk("blocked_id", () => user.id),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.blockerId, t.blockedId] }),
    index("blocks_blocked_idx").on(t.blockedId),
  ],
);

export const reports = sqliteTable(
  "reports",
  {
    id: idPk(),
    reporterId: cascadeFk("reporter_id", () => user.id),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    reportedUserId: text("reported_user_id").references(() => user.id, { onDelete: "set null" }),
    reason: text("reason").notNull(),
    note: text("note"),
    status: text("status").notNull().default("open"),
    createdAt: createdAt(),
    handledAt: ts("handled_at"),
    clubId: text("club_id").references(() => clubs.id, { onDelete: "set null" }),
    reportedText: text("reported_text"),
    reportedImage: text("reported_image"), // the post's picture, in MEDIA
  },
  (t) => [
    index("reports_status_idx").on(t.status, t.createdAt),
    index("reports_reporter_idx").on(t.reporterId),
    index("reports_reported_idx")
      .on(t.reportedUserId)
      .where(sql`reported_user_id IS NOT NULL`),
    index("reports_club_idx")
      .on(t.clubId)
      .where(sql`club_id IS NOT NULL`),
  ],
);

type ReportedPerson = {
  id: string;
  username: string | null;
  name: string | null;
  email: string;
  ip: string | null;
  /** When that address was last seen (the session's updated_at); absent on copies made before it was kept. */
  ipAt?: number | null;
};
export type ReportRecord = {
  targetType: string;
  targetId: string;
  reason: string;
  note: string | null;
  text: string | null;
  image: string | null;
  reportedAt: number;
  read: string | null;
  reporter: ReportedPerson | null;
  reported: ReportedPerson | null;
};

/**
 * What a child safety report was about, for Foxing's admins alone. It names people inside `record`, never by a key to their
 * account, so no deletion reaches it. Made when a report is sent to NCMEC (kept until `keepUntil`, one year on: 18 U.S.C.
 * 2258A(h)), and when an account in a report nobody has answered yet is deleted (`sentAt` is null until an admin answers it). Any
 * report an admin keeps (`keptRecords`) is copied too when an account in it is deleted, due at once so the hold alone keeps it.
 */
export const reportCopies = sqliteTable("report_copies", {
  id: text("id").primaryKey(), // the report's own id
  record: json<ReportRecord>("record").notNull(),
  sentAt: ts("sent_at"),
  sentReference: text("sent_reference"),
  keepUntil: ts("keep_until"),
});

/**
 * What the nightly clean-up must not erase while a police or court request is open or an audit runs: a report by its id
 * (repositories/kept-records.ts).
 */
export const keptRecords = sqliteTable("kept_records", {
  id: text("id").primaryKey(),
  createdAt: createdAt(),
});

export const readingLists = sqliteTable(
  "reading_lists",
  {
    id: idPk(),
    userId: cascadeFk("user_id", () => user.id),
    title: text("title").notNull(),
    slug: text("slug"),
    description: text("description"),
    coverUrl: text("cover_url"),
    isPublic: bool("is_public").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("reading_lists_user_idx").on(t.userId)],
);

export const readingListBooks = sqliteTable(
  "reading_list_books",
  {
    id: idPk(),
    listId: cascadeFk("list_id", () => readingLists.id),
    bookId: cascadeFk("book_id", () => books.id),
    position: integer("position").notNull().default(0),
    note: text("note"),
    addedAt: ts("added_at"),
    addedBy: text("added_by").references(() => user.id, { onDelete: "set null" }), // a club's want list: who put it there
  },
  (t) => [
    uniqueIndex("reading_list_books_list_book_uq").on(t.listId, t.bookId),
    index("reading_list_books_book_idx").on(t.bookId),
    index("reading_list_books_added_by_idx")
      .on(t.addedBy)
      .where(sql`added_by IS NOT NULL`),
  ],
);

export const activityEvents = sqliteTable(
  "activity_events",
  {
    id: idPk(),
    userId: cascadeFk("user_id", () => user.id),
    type: text("type").notNull(),
    bookId: text("book_id").references(() => books.id, { onDelete: "set null" }),
    targetId: text("target_id"),
    data: text("data", { mode: "json" }).notNull(),
    visibility: text("visibility").notNull().default("public"),
    createdAt: createdAt(),
  },
  (t) => [
    index("activity_user_idx").on(t.userId),
    index("activity_events_user_created_idx").on(t.userId, t.createdAt),
    index("activity_created_idx").on(t.createdAt),
  ],
);
