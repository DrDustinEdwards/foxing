import type { Locator } from "@foxing/types";
import {
  sqliteTable,
  text,
  index,
  primaryKey,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";
import { bool, cascadeFk, createdAt, idPk, json, ts, updatedAt } from "./_helpers";
import { user } from "./auth";
import { bookChapters, books } from "./catalog";
import { clubs } from "./clubs";

export const annotations = sqliteTable(
  "annotations",
  {
    id: idPk(),
    userId: cascadeFk("user_id", () => user.id),
    // nullable: commonplace entries can come from outside the catalog.
    bookId: text("book_id").references(() => books.id, { onDelete: "cascade" }),
    // set for club passage comments.
    clubId: text("club_id").references(() => clubs.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // highlight | note | bookmark | comment | commonplace
    locator: json<Locator>("locator"), // Readium Locator; null for external commonplace
    selectedText: text("selected_text"),
    normalizedText: text("normalized_text"), // computed on write; popular-highlights key
    body: text("body"), // note/comment content
    color: text("color"), // 7 semantic colors, highlight only
    chapterId: text("chapter_id").references(() => bookChapters.id, { onDelete: "set null" }),
    // A shared note a leader took down.
    removedAt: ts("removed_at"),
    heldAt: ts("held_at"), // the screen was unsure: its writer sees it, marked as waiting, until a person looks
    removedBy: text("removed_by").references(() => user.id, { onDelete: "set null" }),
    removedReason: text("removed_reason"),
    sourceTitle: text("source_title"), // external commonplace
    visibility: text("visibility").notNull().default("private"), // private | friends | read | public; club on notes from before reads
    containsSpoilers: bool("contains_spoilers").notNull().default(false),
    isPinned: bool("is_pinned").notNull().default(false),
    parentId: text("parent_id").references((): AnySQLiteColumn => annotations.id, {
      onDelete: "cascade",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("annotations_user_book_idx").on(t.userId, t.bookId),
    // popular highlights: distinct users per normalized_text where visibility=public.
    index("annotations_popular_idx").on(t.bookId, t.type, t.visibility, t.normalizedText),
    index("annotations_club_book_idx").on(t.clubId, t.bookId),
    index("annotations_chapter_idx").on(t.chapterId, t.clubId),
    index("annotations_parent_idx").on(t.parentId),
    index("annotations_updated_idx").on(t.updatedAt),
  ],
);

// Named reactions only; kind is 'like' or a named reaction (no emoji in UI chrome).
export const reactions = sqliteTable(
  "reactions",
  {
    userId: cascadeFk("user_id", () => user.id),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    kind: text("kind").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.targetType, t.targetId, t.kind] }),
    index("reactions_target_idx").on(t.targetType, t.targetId),
  ],
);
