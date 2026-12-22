import { and, eq, lt, ne } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import type { Db } from "../db";
import type { NotificationPrefs } from "../domain/push";
import { notifications, profiles, pushTickets, pushTokens, user } from "../schema";

export type PushToken = typeof pushTokens.$inferSelect;

/** A token names one device: registering it takes it off any other account, so a phone handed on stops getting the last reader's alerts. */
export async function registerToken(
  db: Db,
  userId: string,
  token: string,
  platform: string,
): Promise<void> {
  await db.batch([
    db.delete(pushTokens).where(and(eq(pushTokens.token, token), ne(pushTokens.userId, userId))),
    db
      .insert(pushTokens)
      .values({ userId, token, platform, lastSeenAt: new Date() })
      .onConflictDoUpdate({
        target: [pushTokens.userId, pushTokens.token],
        set: { platform, lastSeenAt: new Date() },
      }),
  ]);
}

export async function deleteToken(db: Db, userId: string, token: string): Promise<void> {
  await db
    .delete(pushTokens)
    .where(and(eq(pushTokens.userId, userId), eq(pushTokens.token, token)));
}

export async function listTokens(db: Db, userId: string): Promise<PushToken[]> {
  return db.select().from(pushTokens).where(eq(pushTokens.userId, userId));
}

/** Keyed by token alone: a dead token is dead for whichever user owned it. */
export async function pruneTokens(db: Db, tokens: string[]): Promise<void> {
  if (tokens.length === 0) return;
  // One statement, the list bound as one JSON parameter: no ceiling, and the prune stays atomic.
  await db.delete(pushTokens).where(inList(pushTokens.token, tokens));
}

export type PushTicket = { ticketId: string; token: string };

export async function saveTickets(db: Db, tickets: PushTicket[], nowMs: number): Promise<void> {
  if (tickets.length === 0) return;
  const createdAt = new Date(nowMs);
  const rows = tickets.map((t) => ({ ...t, createdAt }));
  // 3 bound values a row, well inside D1's 100 a statement.
  for (let i = 0; i < rows.length; i += 30) {
    await db
      .insert(pushTickets)
      .values(rows.slice(i, i + 30))
      .onConflictDoNothing();
  }
}

/** Tickets sent before a cutoff, oldest first: Expo has their receipts by then. */
export async function ticketsBefore(
  db: Db,
  beforeMs: number,
  limit: number,
): Promise<PushTicket[]> {
  return db
    .select({ ticketId: pushTickets.ticketId, token: pushTickets.token })
    .from(pushTickets)
    .where(lt(pushTickets.createdAt, new Date(beforeMs)))
    .orderBy(pushTickets.createdAt)
    .limit(limit);
}

export async function deleteTickets(db: Db, ticketIds: string[]): Promise<void> {
  if (ticketIds.length === 0) return;
  await db.delete(pushTickets).where(inList(pushTickets.ticketId, ticketIds));
}

export async function deleteTicketsBefore(db: Db, beforeMs: number): Promise<void> {
  await db.delete(pushTickets).where(lt(pushTickets.createdAt, new Date(beforeMs)));
}

export type DeliveryContext = {
  notification: typeof notifications.$inferSelect;
  email: string | null;
  timezone: string | null;
  prefs: NotificationPrefs | null;
  tokens: PushToken[];
} | null;

export async function loadDeliveryContext(
  db: Db,
  notificationId: string,
): Promise<DeliveryContext> {
  const [notification] = await db
    .select()
    .from(notifications)
    .where(eq(notifications.id, notificationId))
    .limit(1);
  if (!notification) return null;

  const [profile] = await db
    .select({
      timezone: profiles.timezone,
      prefs: profiles.notificationPrefs,
      email: user.email,
    })
    .from(profiles)
    .innerJoin(user, eq(user.id, profiles.id))
    .where(eq(profiles.id, notification.userId))
    .limit(1);
  if (!profile) return null;

  const tokens = await listTokens(db, notification.userId);
  return {
    notification,
    email: profile.email,
    timezone: profile.timezone,
    prefs: (profile.prefs as NotificationPrefs | null) ?? null,
    tokens,
  };
}
