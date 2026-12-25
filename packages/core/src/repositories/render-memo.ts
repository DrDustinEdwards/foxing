// Stored renders (schema renderMemo): read by key, written once, dropped by a purge. The key and the render live in
// apps/web/app/lib/render-memo.server.ts.
//
// A render is exactly as fresh as the edge copy it feeds. A row's key starts with the table's GENERATION, a counter kept in the
// `~gen` row (its `html` column). Every purge of the stored pages (a Journal edit, a media change, a rename: all go through the
// Renderer's purgePages) adds one, so a row made under an earlier generation is never read. A render takes the generation
// BEFORE it starts and keys its row with it, so one that began before a write and finished after the purge lands under the old
// generation and is refused. The counter is in D1, so no clock decides it. A row also expires after the edge copy's own fresh
// day, which is what bounds a change the purge never sees (a restore, a hand-run migration).
import { sql } from "drizzle-orm";
import type { Db } from "../db";
import { renderMemo } from "../schema";

/** The row whose `html` is the generation; it holds no render. */
export const RENDER_MEMO_GENERATION_KEY = "~gen";
/** A row older than this is not read and is deleted when pruned: the edge copy's own fresh lifetime (publicPageHeaders, one day). */
const RENDER_MEMO_FRESH_MS = 24 * 60 * 60 * 1000;

export type RenderMemoRead = {
  /** The generation this read saw; a render that follows keys its row with it. */
  generation: string;
  /** The stored HTML, or null for a miss. */
  html: string | null;
};

/** One query: the generation and, under it, the row for `suffix`. */
export async function readRenderMemo(db: Db, suffix: string, now: number): Promise<RenderMemoRead> {
  const generation = sql`COALESCE((SELECT html FROM render_memo WHERE key = ${RENDER_MEMO_GENERATION_KEY}), '0')`;
  const rows = await db.all<{ generation: string; html: string | null }>(
    sql`SELECT ${generation} AS generation, (SELECT html FROM render_memo WHERE key = ${generation} || ':' || ${suffix} AND created_at >= ${now - RENDER_MEMO_FRESH_MS}) AS html`,
  );
  const [row] = rows;
  return { generation: row?.generation ?? "0", html: row?.html ?? null };
}

/** `startedAt` is when the render began; `generation` is the one read before it. */
export async function writeRenderMemo(
  db: Db,
  generation: string,
  suffix: string,
  html: string,
  startedAt: number,
): Promise<void> {
  const createdAt = new Date(startedAt);
  await db
    .insert(renderMemo)
    .values({ key: `${generation}:${suffix}`, html, createdAt })
    .onConflictDoUpdate({ target: renderMemo.key, set: { html, createdAt } });
}

/** Called by the Renderer's purge: every row made under an earlier generation stops being read, and is deleted. */
export async function purgeRenderMemo(db: Db, now: number): Promise<void> {
  const at = new Date(now);
  await db.batch([
    db
      .insert(renderMemo)
      .values({ key: RENDER_MEMO_GENERATION_KEY, html: "1", createdAt: at })
      .onConflictDoUpdate({
        target: renderMemo.key,
        set: { html: sql`CAST(${renderMemo.html} AS INTEGER) + 1`, createdAt: at },
      }),
    pruneStmt(db, now, true),
  ]);
}

/** Deletes the rows past the fresh day. */
export async function pruneRenderMemo(db: Db, now: number): Promise<void> {
  await pruneStmt(db, now, false);
}

/** Deletes the rows no read can reach: those of an earlier generation (with `stale`) and those past the fresh day. */
function pruneStmt(db: Db, now: number, stale: boolean) {
  const current = sql`(SELECT html FROM render_memo WHERE key = ${RENDER_MEMO_GENERATION_KEY}) || ':%'`;
  const old = sql`created_at < ${now - RENDER_MEMO_FRESH_MS}`;
  return db
    .delete(renderMemo)
    .where(
      sql`key != ${RENDER_MEMO_GENERATION_KEY} AND ${stale ? sql`(key NOT LIKE ${current} OR ${old})` : old}`,
    );
}
