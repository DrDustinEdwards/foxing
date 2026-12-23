import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type { StoredSense } from "../domain/dictionary";
import { cascadeFk, createdAt, idPk, json } from "./_helpers";
import { user } from "./auth";
import { bookChapters, books } from "./catalog";

export const companionThreads = sqliteTable(
  "companion_threads",
  {
    id: idPk(),
    userId: cascadeFk("user_id", () => user.id),
    bookId: cascadeFk("book_id", () => books.id),
    mode: text("mode"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("companion_threads_user_book_uq").on(t.userId, t.bookId)],
);

export const companionMessages = sqliteTable(
  "companion_messages",
  {
    id: idPk(),
    threadId: cascadeFk("thread_id", () => companionThreads.id),
    role: text("role").notNull(), // user | assistant
    action: text("action"),
    content: text("content").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("companion_messages_thread_idx").on(t.threadId)],
);

// One row per reader per UTC month: the companion quota, written only by companionRepo.reserveUsage/settleUsage, each one statement,
// so parallel requests cannot all pass the cap on the same reading.
export const companionUsage = sqliteTable(
  "companion_usage",
  {
    userId: cascadeFk("user_id", () => user.id),
    month: text("day").notNull(), // YYYY-MM, UTC; the column was named for an earlier daily quota
    costCents: integer("cost_cents").notNull().default(0),
    requests: integer("requests").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.month] })],
);

// One summary per chapter, made when first needed and again when text_hash no longer matches. Only for a book the AI may read.
export const chapterDigests = sqliteTable("chapter_digests", {
  chapterId: text("chapter_id")
    .primaryKey()
    .references(() => bookChapters.id, { onDelete: "cascade" }),
  textHash: text("text_hash").notNull(),
  summary: text("summary").notNull(),
  characters: json<{ name: string; description: string }[]>("characters").notNull(),
  model: text("model").notNull(),
  createdAt: createdAt(),
});

// The free lookup, loaded from Wiktionary data by scripts/dictionary (never by a migration or the app).
export const dictionaryWords = sqliteTable(
  "dictionary_words",
  {
    language: text("language").notNull(),
    word: text("word").notNull(),
    senses: json<StoredSense[]>("senses").notNull(),
  },
  (t) => [primaryKey({ columns: [t.language, t.word] })],
);
