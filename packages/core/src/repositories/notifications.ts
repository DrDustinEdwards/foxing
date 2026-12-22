// Notifications are WRITTEN only by the core event emitter; this is the read + mark-read surface. Push delivery is gated in domain/push.ts.
import { inList, olderThan } from "@dustinedwards/site-runtime/d1";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db";
import { notifications } from "../schema";

export type Notification = typeof notifications.$inferSelect;

export async function listForUser(
  db: Db,
  userId: string,
  opts: { cursor?: { at: number; id: string } | null; limit?: number; type?: string } = {},
): Promise<Notification[]> {
  const limit = Math.min(opts.limit ?? 40, 100);
  const conds = [eq(notifications.userId, userId)];
  if (opts.type) conds.push(eq(notifications.type, opts.type));
  if (opts.cursor)
    conds.push(
      olderThan(
        notifications.createdAt,
        notifications.id,
        new Date(opts.cursor.at),
        opts.cursor.id,
      ),
    );
  return db
    .select()
    .from(notifications)
    .where(and(...conds))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(limit);
}

export async function unreadCount(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)));
  return row?.n ?? 0;
}

export async function markRead(db: Db, userId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.userId, userId), inArray(notifications.id, ids)));
}

export async function markAllRead(db: Db, userId: string): Promise<void> {
  await db
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)));
}

/** When a row is due: its deliver_at, or when it was written. */
const dueAt = sql<number>`coalesce(${notifications.deliverAt}, ${notifications.createdAt})`;

/** Notifications not yet sent whose time has come, oldest first. One that became due before `sinceMs` is too stale to send. */
export async function listDue(db: Db, sinceMs: number, nowMs: number): Promise<Notification[]> {
  return db
    .select()
    .from(notifications)
    .where(
      and(isNull(notifications.pushedAt), sql`${dueAt} > ${sinceMs}`, sql`${dueAt} <= ${nowMs}`),
    )
    .orderBy(asc(dueAt))
    .limit(500);
}

/** Sent, or settled as not to be sent: the sweep leaves it alone from here. */
export async function markPushed(db: Db, id: string, nowMs: number): Promise<void> {
  await db
    .update(notifications)
    .set({ pushedAt: new Date(nowMs) })
    .where(eq(notifications.id, id));
}

export async function markEmailed(db: Db, id: string, nowMs: number): Promise<void> {
  await db
    .update(notifications)
    .set({ emailedAt: new Date(nowMs) })
    .where(eq(notifications.id, id));
}

/** Quiet hours: hold the row until they end. */
export async function delayUntil(db: Db, id: string, untilMs: number): Promise<void> {
  await db
    .update(notifications)
    .set({ deliverAt: new Date(untilMs) })
    .where(eq(notifications.id, id));
}

/** When each of these readers last got a daily message. */
export async function lastDailyAt(db: Db, userIds: string[]): Promise<Map<string, number>> {
  if (userIds.length === 0) return new Map();
  const rows = await db
    .select({ userId: notifications.userId, at: sql<number>`max(${notifications.createdAt})` })
    .from(notifications)
    .where(
      and(inList(notifications.userId, userIds), sql`${notifications.dedupeKey} LIKE 'daily:%'`),
    )
    .groupBy(notifications.userId);
  return new Map(rows.map((r) => [r.userId, Number(r.at)]));
}
