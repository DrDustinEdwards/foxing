// profiles.id == better-auth user id. Ratings/reviews live ONLY in diary_entries; user_books is shelf state only. FKs cascade from the user root for GDPR deletion.
import type { Locator } from "@foxing/types";
import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  index,
  unique,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { bool, cascadeFk, createdAt, idPk, json, ts, updatedAt } from "./_helpers";
import type { NotificationPrefs } from "../domain/push";
import { user } from "./auth";
import { bookChapters, books } from "./catalog";
import { clubs } from "./clubs";

type VisibilityPrefs = {
  profile?: string;
  progress?: string;
  defaultAnnotation?: string;
};

export const profiles = sqliteTable(
  "profiles",
  {
    id: text("id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    username: text("username").notNull().unique(),
    displayName: text("display_name"),
    avatarUrl: text("avatar_url"),
    backdropUrl: text("backdrop_url"),
    bio: text("bio"),
    favoriteGenres: json<string[]>("favorite_genres"),
    subscriptionTier: text("subscription_tier").notNull().default("free"), // free | plus
    // Billing. The tier and these follow the reader's orders (repositories/plus.ts); an admin may set the tier too, until their next order event.
    stripeCustomerId: text("stripe_customer_id"),
    // When the reader agreed that their selections, questions and reading go to Anthropic; null until they do, and no AI call before.
    aiConsentAt: ts("ai_consent_at"),
    // When the reader agreed that an AI model reads what they share before other readers see it; null until they do, and nothing of
    // theirs is shared before (domain/screen.ts).
    shareConsentAt: ts("share_consent_at"),
    subscriptionStatus: text("subscription_status"), // Stripe status: active|trialing|past_due|canceled|...
    subscriptionPeriodEnd: ts("subscription_period_end"), // current period end (renewal / trial end)
    visibility: json<VisibilityPrefs>("visibility"),
    notificationPrefs: json<NotificationPrefs>("notification_prefs"),
    isSuspended: bool("is_suspended").notNull().default(false),
    timezone: text("timezone"),
    onboardedAt: ts("onboarded_at"),
    adultConfirmedAt: ts("adult_confirmed_at"), // "I am 18 or older": paying, selling, sharing an email
    videoRemovedAt: ts("video_removed_at"), // removed from video for abuse: no room anywhere on Foxing
    storeUnder18At: ts("store_under_18_at"), // the phone's app store said under 18; while set, nobody can confirm 18 or older
    // When the reader turned one-to-one messages on, which is also their yes to the screen reading what they send; null is off.
    messagesOnAt: ts("messages_on_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("profiles_stripe_customer_idx")
      .on(t.stripeCustomerId)
      .where(sql`stripe_customer_id IS NOT NULL`),
  ],
);

export const userBooks = sqliteTable(
  "user_books",
  {
    id: idPk(),
    userId: cascadeFk("user_id", () => user.id),
    bookId: cascadeFk("book_id", () => books.id),
    status: text("status").notNull(), // want | reading | finished | paused | abandoned
    progress: json<Locator>("progress"),
    progressPct: real("progress_pct").notNull().default(0),
    startedAt: ts("started_at"),
    finishedAt: ts("finished_at"),
    pausedAt: ts("paused_at"),
    pausedNote: text("paused_note"),
    abandonedAt: ts("abandoned_at"),
    moodTags: json<string[]>("mood_tags"),
    personalNotes: text("personal_notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("user_books_user_book_uq").on(t.userId, t.bookId),
    index("user_books_book_idx").on(t.bookId),
    index("user_books_updated_idx").on(t.updatedAt),
    index("user_books_created_idx").on(t.createdAt),
  ],
);

// One row per time a reader goes through a book, so a re-read keeps the first finish date. user_books holds the shelf state.
// The migration also adds CHECK (finished_at IS NULL OR finished_at >= started_at).
export const readThroughs = sqliteTable(
  "read_throughs",
  {
    id: idPk(),
    userId: cascadeFk("user_id", () => user.id),
    bookId: cascadeFk("book_id", () => books.id),
    startedAt: ts("started_at").notNull(),
    finishedAt: ts("finished_at"),
    progressPct: real("progress_pct").notNull().default(0),
  },
  (t) => [
    index("read_throughs_ub_idx").on(t.userId, t.bookId),
    index("read_throughs_book_idx").on(t.bookId),
  ],
);

// What a reader did with each chapter on one trip through the book. Jumping past a chapter finishes nothing, and revealed_at ("Show me
// anyway") never counts as finished.
export const readerChapters = sqliteTable(
  "reader_chapters",
  {
    readThroughId: cascadeFk("read_through_id", () => readThroughs.id),
    chapterId: cascadeFk("chapter_id", () => bookChapters.id),
    userId: cascadeFk("user_id", () => user.id),
    bookId: cascadeFk("book_id", () => books.id),
    reachedAt: ts("reached_at"),
    finishedAt: ts("finished_at"),
    revealedAt: ts("revealed_at"),
    source: text("source").notNull(), // position | done
  },
  (t) => [
    primaryKey({ columns: [t.readThroughId, t.chapterId] }),
    index("reader_chapters_user_book_idx").on(t.userId, t.bookId),
    index("reader_chapters_chapter_idx").on(t.chapterId),
    index("reader_chapters_book_idx").on(t.bookId),
  ],
);

export const diaryEntries = sqliteTable(
  "diary_entries",
  {
    id: idPk(),
    userId: cascadeFk("user_id", () => user.id),
    bookId: cascadeFk("book_id", () => books.id),
    logDate: ts("log_date").notNull(),
    ratingHalf: integer("rating_half"), // 1-10 halves
    review: text("review"),
    containsSpoilers: bool("contains_spoilers").notNull().default(false),
    visibility: text("visibility").notNull().default("private"), // private | friends | public
    clubId: text("club_id").references(() => clubs.id, { onDelete: "set null" }), // a rating shared with a book club
    slug: text("slug"),
    heldAt: ts("held_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("diary_user_book_idx").on(t.userId, t.bookId),
    index("diary_updated_idx").on(t.updatedAt),
    index("diary_book_visibility_idx").on(t.bookId, t.visibility, t.logDate),
    index("diary_club_idx").on(t.clubId),
  ],
);

export const readingSessions = sqliteTable(
  "reading_sessions",
  {
    id: idPk(),
    userId: cascadeFk("user_id", () => user.id),
    bookId: cascadeFk("book_id", () => books.id),
    startedAt: ts("started_at").notNull(),
    endedAt: ts("ended_at"),
    pagesRead: integer("pages_read").notNull().default(0),
    avgWpm: real("avg_wpm"),
    lastWpm: real("last_wpm"),
    createdAt: createdAt(),
  },
  (t) => [
    index("sessions_user_book_idx").on(t.userId, t.bookId),
    index("sessions_book_idx").on(t.bookId),
  ],
);

export const readingStreaks = sqliteTable("reading_streaks", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  currentStreak: integer("current_streak").notNull().default(0),
  longestStreak: integer("longest_streak").notNull().default(0),
  lastReadDate: ts("last_read_date"),
  totalPagesRead: integer("total_pages_read").notNull().default(0),
  updatedAt: updatedAt(),
});

/** What makes two goals the same one. A reader holds one goal of a type for a period; a year has no month or week, hence ifnull. */
export const goalPeriodKey = (
  t: Record<"userId" | "type" | "periodType" | "year" | "month" | "week", AnySQLiteColumn>,
) =>
  [
    t.userId,
    t.type,
    t.periodType,
    t.year,
    sql`ifnull(${t.month}, 0)`,
    sql`ifnull(${t.week}, 0)`,
  ] as const;

export const readingGoals = sqliteTable(
  "reading_goals",
  {
    id: idPk(),
    userId: cascadeFk("user_id", () => user.id),
    type: text("type").notNull(), // books | pages | minutes
    target: integer("target").notNull(),
    periodType: text("period_type").notNull(), // year | month | week
    year: integer("year").notNull(),
    month: integer("month"),
    week: integer("week"),
    createdAt: createdAt(),
  },
  (t) => [
    index("goals_user_idx").on(t.userId),
    uniqueIndex("reading_goals_period_uq").on(...goalPeriodKey(t)),
  ],
);

export const vocabulary = sqliteTable(
  "vocabulary",
  {
    id: idPk(),
    userId: cascadeFk("user_id", () => user.id),
    bookId: text("book_id").references(() => books.id, {
      onDelete: "set null",
    }),
    word: text("word").notNull(),
    definition: text("definition").notNull(),
    contextSentence: text("context_sentence"),
    aiContext: text("ai_context"),
    mastered: bool("mastered").notNull().default(false),
    lookedUpAt: ts("looked_up_at").notNull(),
    createdAt: createdAt(),
    // Nullable so the additive migration needs no backfill default (SQLite forbids a
    // NOT NULL ADD COLUMN without one). Sync coalesces null -> created_at for LWW/pull.
    updatedAt: ts("updated_at"),
  },
  (t) => [index("vocabulary_updated_idx").on(t.userId, t.updatedAt)],
);

export const customShelves = sqliteTable(
  "custom_shelves",
  {
    id: idPk(),
    userId: cascadeFk("user_id", () => user.id),
    name: text("name").notNull(),
    description: text("description"),
    isPublic: bool("is_public").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("custom_shelves_user_idx").on(t.userId)],
);

export const customShelfBooks = sqliteTable(
  "custom_shelf_books",
  {
    shelfId: cascadeFk("shelf_id", () => customShelves.id),
    bookId: cascadeFk("book_id", () => books.id),
    addedAt: ts("added_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.shelfId, t.bookId] }),
    index("custom_shelf_books_book_idx").on(t.bookId),
  ],
);

// A trigger on each synced table appends (user, resource, row key) here. No app reads it since GET /sync went; the triggers and the table go with the next clean-up. Pruned by the prune-sync-changes cron.
export const syncChanges = sqliteTable(
  "sync_changes",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    userId: text("user_id").notNull(),
    resource: text("resource").notNull(),
    rowId: text("row_id").notNull(),
    at: ts("at").notNull(),
  },
  (t) => [index("sync_changes_user_seq_idx").on(t.userId, t.seq)],
);
