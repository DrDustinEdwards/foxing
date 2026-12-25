// A reader's notifications: listing them, marking them read, and what the push sweep takes up. Rows are written where the news happens
// (the event handlers, the money notices, the sweeps). What goes out as a push is domain/push.ts.
import { and, asc, desc, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import { type Db, inList, olderThan } from "../db";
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
    .where(and(eq(notifications.userId, userId), inList(notifications.id, ids)));
}

export async function markAllRead(db: Db, userId: string): Promise<void> {
  await db
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)));
}

/** When a row is due: its deliver_at, or when it was written. */
const dueAt = sql<number>`coalesce(${notifications.deliverAt}, ${notifications.createdAt})`;

/** One sweep's share: each row costs a handful of queries, and the rest wait five minutes for the next. */
const SWEEP_ROWS = 150;

/** Notifications not yet sent whose time has come, oldest first. One that became due before `sinceMs` is too stale to send. */
export async function listDue(db: Db, sinceMs: number, nowMs: number): Promise<Notification[]> {
  const since = new Date(sinceMs);
  const now = new Date(nowMs);
  // Spelled per column, not on the coalesce, so the created_at and deliver_at indexes serve it.
  return db
    .select()
    .from(notifications)
    .where(
      and(
        isNull(notifications.pushedAt),
        or(
          and(
            isNull(notifications.deliverAt),
            gt(notifications.createdAt, since),
            lte(notifications.createdAt, now),
          ),
          and(gt(notifications.deliverAt, since), lte(notifications.deliverAt, now)),
        ),
      ),
    )
    .orderBy(asc(dueAt))
    .limit(SWEEP_ROWS);
}

/** Takes the row for this sweep by settling it before anything is sent, so no second sweep and no failed write afterwards can send it again. False when another sweep has it. */
export async function claim(db: Db, id: string, nowMs: number): Promise<boolean> {
  const rows = await db
    .update(notifications)
    .set({ pushedAt: new Date(nowMs) })
    .where(and(eq(notifications.id, id), isNull(notifications.pushedAt)))
    .returning({ id: notifications.id });
  return rows.length > 0;
}

export async function markEmailed(db: Db, id: string, nowMs: number): Promise<void> {
  await db
    .update(notifications)
    .set({ emailedAt: new Date(nowMs) })
    .where(eq(notifications.id, id));
}

/** Gives a claimed row back to be sent at `untilMs`: when quiet hours end, or a while after a send that did not go. */
export async function release(db: Db, id: string, untilMs: number): Promise<void> {
  await db
    .update(notifications)
    .set({ pushedAt: null, deliverAt: new Date(untilMs) })
    .where(eq(notifications.id, id));
}

/** When each of these readers last got a daily message. */
export async function lastDailyAt(db: Db, userIds: string[]): Promise<Map<string, number>> {
  if (userIds.length === 0) return new Map();
  const rows = await db
    .select({ userId: notifications.userId, at: sql<number>`max(${notifications.createdAt})` })
    .from(notifications)
    .where(
      // GLOB, not LIKE: it is case-sensitive, so the (user_id, dedupe_key) index serves the prefix.
      and(inList(notifications.userId, userIds), sql`${notifications.dedupeKey} GLOB 'daily:*'`),
    )
    .groupBy(notifications.userId);
  return new Map(rows.map((r) => [r.userId, Number(r.at)]));
}
