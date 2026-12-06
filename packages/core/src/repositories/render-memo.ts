// Stored renders (schema renderMemo): read by key, written once, pruned by age. The key and the render live in
// apps/web/app/lib/render-memo.server.ts.
import { and, eq, gt, lt } from "drizzle-orm";
import type { Db } from "../db";
import { renderMemo } from "../schema";

/**
 * A stored render older than this is not read. The key names the source and Prelum's version, not what the render looked up
 * (image sizes, a linked post's title) or this site's own render code, and a write's edge purge does not reach this table, so
 * the age limit is what bounds how long a change to those shows.
 */
export const RENDER_MEMO_MAX_AGE_MS = 60 * 60 * 1000;
/** Rows older than this are deleted. */
export const RENDER_MEMO_PRUNE_AFTER_MS = 24 * 60 * 60 * 1000;

export async function getRenderMemo(db: Db, key: string, now: number): Promise<string | null> {
  const [row] = await db
    .select({ html: renderMemo.html })
    .from(renderMemo)
    .where(
      and(
        eq(renderMemo.key, key),
        gt(renderMemo.createdAt, new Date(now - RENDER_MEMO_MAX_AGE_MS)),
      ),
    )
    .limit(1);
  return row?.html ?? null;
}

export async function putRenderMemo(db: Db, key: string, html: string, now: number): Promise<void> {
  const createdAt = new Date(now);
  await db
    .insert(renderMemo)
    .values({ key, html, createdAt })
    .onConflictDoUpdate({ target: renderMemo.key, set: { html, createdAt } });
}

export async function pruneRenderMemo(db: Db, now: number): Promise<void> {
  await db
    .delete(renderMemo)
    .where(lt(renderMemo.createdAt, new Date(now - RENDER_MEMO_PRUNE_AFTER_MS)));
}
