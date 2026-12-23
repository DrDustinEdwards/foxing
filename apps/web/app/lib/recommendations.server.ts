import { logEvent } from "@dustinedwards/site-runtime/log";
import { createDb, getRecommendations } from "@foxing/core";
import type { RecommendationSet } from "@foxing/core";
import type { Recommendation } from "@foxing/types";
import { anthropicStructured } from "./anthropic.server";

export async function loadRecommendations(
  env: Env,
  userId: string,
  opts: { refresh?: boolean } = {},
): Promise<RecommendationSet> {
  const db = createDb(env.DB);
  return getRecommendations(db, userId, {
    caller: anthropicStructured(env),
    kv: env.APP_KV ?? null,
    refresh: opts.refresh,
  });
}

/** How long Today keeps a reader's suggestions: the ranking reads the whole catalog, and a first screen should not on every visit. */
const SUGGESTED_TTL_S = 6 * 60 * 60;

/**
 * Books for Today's "You might like", ranked from the reader's own shelves and ratings. No AI is asked, so the first screen spends
 * none of their allowance. Kept per reader for six hours; a failure gives none, since the row is an extra.
 */
export async function suggestedBooks(env: Env, userId: string): Promise<Recommendation[]> {
  const key = `today-suggested:${userId}`;
  try {
    const kept = await env.APP_KV?.get<Recommendation[]>(key, "json");
    if (kept) return kept;
    const { recommendations } = await getRecommendations(createDb(env.DB), userId, {
      caller: null,
      kv: null,
    });
    await env.APP_KV?.put(key, JSON.stringify(recommendations), { expirationTtl: SUGGESTED_TTL_S });
    return recommendations;
  } catch (error) {
    logEvent("today_row_failed", { row: "suggested", error }, { level: "error" });
    return [];
  }
}
