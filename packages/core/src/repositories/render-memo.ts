// Stored renders (schema renderMemo): read by key, written once, pruned by age. The key and the render live in
// apps/web/app/lib/render-memo.server.ts.
import { and, eq, gt, lt } from "drizzle-orm";
import type { Db } from "../db";
import { renderMemo } from "../schema";

/** A stored render older than this is not read: the sizes of the images it names may have changed since. */
export const RENDER_MEMO_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Rows older than this are deleted. */
export const RENDER_MEMO_PRUNE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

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
