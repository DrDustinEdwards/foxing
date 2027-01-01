// Connecting an assistant outside Foxing to a reader's account, by a key kept only as a hash. The reader makes one on /connect and carries
// it over themselves, or allows an app on /oauth/authorize, whose sign-in then holds the key (apps/web/app/lib/mcp/oauth.server.ts). What a
// key may do is the API's list (packages/api/src/middleware/connection.ts).
import { sha256Hex, base64url } from "@dustinedwards/site-runtime/encoding";
import { CONNECTION_LABELS, type Connection, type ConnectionApp } from "@foxing/types";
import { and, desc, eq, gt, lt, not, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { Db } from "../db";
import { connections } from "../schema";
import { DAY_MS } from "../time";
import { domainErrors } from "./errors";

/** A key nobody has used this long opens nothing. */
const IDLE_MS = 180 * DAY_MS;
/** How often a key's use is written down. */
const SEEN_MS = 60 * 60_000;
const MOST = 10;

const KEY = /^fxc_[\w-]{43}$/;

const live = (now: Date) =>
  gt(sql`coalesce(${connections.lastUsedAt}, ${connections.createdAt})`, now.getTime() - IDLE_MS);

const mine = (userId: string, now: Date) => and(eq(connections.userId, userId), live(now));

/** A new key, answered here and never again. */
export async function startConnection(
  db: Db,
  userId: string,
  app: ConnectionApp | { name: string; canWrite: boolean },
  now = new Date(),
): Promise<{ key: string }> {
  const as = typeof app === "string" ? { app, name: null, canWrite: true } : { app: "mcp", ...app };
  const key = `fxc_${base64url(crypto.getRandomValues(new Uint8Array(32)))}`;
  // An app signed in again replaces its own connections (by name) that no device has used in the last 30 days.
  if (as.name)
    await db
      .delete(connections)
      .where(
        and(
          eq(connections.userId, userId),
          eq(connections.name, as.name),
          lt(sql`coalesce(${connections.lastUsedAt}, 0)`, now.getTime() - 30 * DAY_MS),
        ),
      );
  // Counted as it is written, so two requests at once cannot both be the tenth.
  const made = await db.all(sql`
    INSERT INTO connections (id, user_id, app, name, can_write, key_hash, created_at)
    SELECT ${nanoid()}, ${userId}, ${as.app}, ${as.name}, ${as.canWrite ? 1 : 0}, ${await sha256Hex(key)}, ${now.getTime()}
    WHERE (SELECT count(*) FROM connections WHERE ${mine(userId, now)}) < ${MOST}
    RETURNING id`);
  if (made.length === 0) throw domainErrors.conflict("Turn off a connected app in Settings first.");
  return { key };
}

/** The connection a key opens; null when it was turned off, never was, or lay unused too long. */
export async function connectionOf(
  db: Db,
  key: string,
  now = new Date(),
): Promise<{ id: string; userId: string; canWrite: boolean } | null> {
  if (!KEY.test(key)) return null;
  const [row] = await db
    .select({
      id: connections.id,
      userId: connections.userId,
      canWrite: connections.canWrite,
      lastUsedAt: connections.lastUsedAt,
    })
    .from(connections)
    .where(and(eq(connections.keyHash, await sha256Hex(key)), live(now)));
  if (!row) return null;
  if (now.getTime() - (row.lastUsedAt?.getTime() ?? 0) > SEEN_MS)
    await db.update(connections).set({ lastUsedAt: now }).where(eq(connections.id, row.id));
  return { id: row.id, userId: row.userId, canWrite: row.canWrite };
}

export async function listConnections(
  db: Db,
  userId: string,
  now = new Date(),
): Promise<Connection[]> {
  const rows = await db
    .select()
    .from(connections)
    .where(mine(userId, now))
    .orderBy(desc(connections.createdAt));
  return rows.map((r) => ({
    id: r.id,
    name: r.name ?? CONNECTION_LABELS[r.app as ConnectionApp],
    canWrite: r.canWrite,
    createdAt: r.createdAt.getTime(),
    lastUsedAt: r.lastUsedAt?.getTime() ?? null,
  }));
}

export async function endConnection(db: Db, userId: string, id: string): Promise<void> {
  await db.delete(connections).where(and(eq(connections.id, id), eq(connections.userId, userId)));
}

/** Keys that lay unused too long. */
export async function sweepConnections(db: Db, now = new Date()): Promise<void> {
  await db.delete(connections).where(not(live(now)));
}
