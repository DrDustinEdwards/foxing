import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { cascadeFk, createdAt, idPk } from "./_helpers";
import { user } from "./auth";
import { books } from "./catalog";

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
    day: text("day").notNull(), // the quota month, YYYY-MM, UTC
    costCents: integer("cost_cents").notNull().default(0),
    requests: integer("requests").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
);
