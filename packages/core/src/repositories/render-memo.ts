// Stored renders (schema renderMemo): read by key, written once, cleared by a purge. The key and the render live in
// apps/web/app/lib/render-memo.server.ts.
//
// A render is as fresh as the edge cache it feeds: every write that purges the stored pages (a Journal edit, a media change, a
// rename) also calls markRenderMemoPurged, and a row made before that mark is never read. A row is stamped with the time its
// render STARTED, so a render that began before a write and finished after the purge is refused too.
import { sql } from "drizzle-orm";
import type { Db } from "../db";
import { renderMemo } from "../schema";

/** The row whose time is the last purge; it holds no render. */
export const RENDER_MEMO_PURGE_KEY = "~purged";
/** Rows older than this are deleted. This only keeps the table small: a row's freshness is the purge mark, not its age. */
export const RENDER_MEMO_PRUNE_AFTER_MS = 24 * 60 * 60 * 1000;

export async function getRenderMemo(db: Db, key: string): Promise<string | null> {
  const [row] = await db
    .select({ html: renderMemo.html })
    .from(renderMemo)
    .where(
      sql`${renderMemo.key} = ${key} AND ${renderMemo.createdAt} >= COALESCE((SELECT created_at FROM render_memo WHERE key = ${RENDER_MEMO_PURGE_KEY}), 0)`,
    )
    .limit(1);
  return row?.html ?? null;
}

/** `startedAt` is when the render began, not when it finished. */
export async function putRenderMemo(
  db: Db,
  key: string,
  html: string,
  startedAt: number,
): Promise<void> {
  const createdAt = new Date(startedAt);
  await db
    .insert(renderMemo)
    .values({ key, html, createdAt })
    .onConflictDoUpdate({ target: renderMemo.key, set: { html, createdAt } });
}

/** Called by the Renderer's purge: every row made before `now` stops being read. */
export async function markRenderMemoPurged(db: Db, now: number): Promise<void> {
  const createdAt = new Date(now);
  await db
    .insert(renderMemo)
    .values({ key: RENDER_MEMO_PURGE_KEY, html: "", createdAt })
    .onConflictDoUpdate({ target: renderMemo.key, set: { createdAt } });
}

export async function pruneRenderMemo(db: Db, now: number): Promise<void> {
  await db
    .delete(renderMemo)
    .where(
      sql`${renderMemo.key} != ${RENDER_MEMO_PURGE_KEY} AND ${renderMemo.createdAt} < ${now - RENDER_MEMO_PRUNE_AFTER_MS}`,
    );
}
