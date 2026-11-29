// Notifications are WRITTEN only by the core event emitter; this is the read + mark-read surface. Push delivery is gated in domain/push.ts.
import { olderThan } from "@dustinedwards/site-runtime/d1";
import { and, asc, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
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

/** Notifications created since a cutoff whose push has not been handled yet, oldest first. */
export async function listUnpushedSince(db: Db, sinceMs: number): Promise<Notification[]> {
  return db
    .select()
    .from(notifications)
    .where(and(isNull(notifications.pushedAt), gt(notifications.createdAt, new Date(sinceMs))))
    .orderBy(asc(notifications.createdAt))
    .limit(500);
}

export async function markPushed(db: Db, id: string, nowMs: number): Promise<void> {
  await db
    .update(notifications)
    .set({ pushedAt: new Date(nowMs) })
    .where(eq(notifications.id, id));
}
