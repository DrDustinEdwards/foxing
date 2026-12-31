// admin_audit_log records every admin/operator write.
import {
  integer,
  sqliteTable,
  text,
  index,
  primaryKey,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { bool, cascadeFk, createdAt, idPk, json, ts, updatedAt } from "./_helpers";
import { user } from "./auth";

export const notifications = sqliteTable(
  "notifications",
  {
    id: idPk(),
    userId: cascadeFk("user_id", () => user.id),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    data: json<Record<string, unknown>>("data"),
    isRead: bool("is_read").notNull().default(false),
    pushedAt: ts("pushed_at"),
    deliverAt: ts("deliver_at"), // null: at once
    emailedAt: ts("emailed_at"),
    dedupeKey: text("dedupe_key"),
    createdAt: createdAt(),
  },
  (t) => [
    index("notifications_user_idx").on(t.userId, t.isRead),
    index("notifications_created_idx").on(t.createdAt),
    index("notifications_deliver_idx").on(t.deliverAt),
    uniqueIndex("notifications_dedupe_uq").on(t.userId, t.dedupeKey),
    index("notifications_user_created_idx").on(t.userId, t.createdAt, t.id),
  ],
);

// An announcement is live when is_active AND now is within [starts_at, ends_at] (null bounds = open-ended).
export const announcements = sqliteTable(
  "announcements",
  {
    id: idPk(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    placement: text("placement").notNull().default("banner"), // banner | home | journal
    linkUrl: text("link_url"),
    linkLabel: text("link_label"),
    isActive: bool("is_active").notNull().default(false),
    startsAt: ts("starts_at"),
    endsAt: ts("ends_at"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("announcements_active_idx").on(t.isActive, t.placement)],
);

export const adminAuditLog = sqliteTable(
  "admin_audit_log",
  {
    id: idPk(),
    action: text("action").notNull(),
    params: json<Record<string, unknown>>("params"),
    actor: text("actor"),
    sourceIp: text("source_ip"),
    performedAt: ts("performed_at").notNull(),
  },
  (t) => [index("admin_audit_log_at_idx").on(t.performedAt)],
);

export const pushTokens = sqliteTable(
  "push_tokens",
  {
    userId: cascadeFk("user_id", () => user.id),
    token: text("token").notNull(),
    platform: text("platform").notNull(), // ios | android
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.token] }), index("push_tokens_token_idx").on(t.token)],
);

// An Expo ticket waiting for its receipt, where a token Apple or Google has dropped first shows (about 15 minutes after the send).
export const pushTickets = sqliteTable(
  "push_tickets",
  {
    ticketId: text("ticket_id").primaryKey(),
    token: text("token").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("push_tickets_created_idx").on(t.createdAt)],
);

// How many times a shop's button was pressed each day (UTC). Nothing about who pressed it.
export const buyClicks = sqliteTable(
  "buy_clicks",
  {
    day: text("day").notNull(),
    retailer: text("retailer").notNull(), // bookshop | amazon
    clicks: integer("clicks").notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.retailer] })],
);
