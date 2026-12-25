import { errorMessage, logEvent } from "@dustinedwards/site-runtime/log";
import { createDb, getRecommendations, profilesRepo, recsKey } from "@foxing/core";
import type { RecommendationSet } from "@foxing/core";
import type { Recommendation } from "@foxing/types";
import { anthropicStructured } from "./anthropic.server";

/** What /find-next-book shows: the AI's kept picks for a Plus reader, else the ranking of their own shelves. Writes nothing. */
export function loadRecommendations(env: Env, userId: string): Promise<RecommendationSet> {
  return getRecommendations(createDb(env.DB), userId, { caller: null, kv: env.APP_KV ?? null });
}

/**
 * Asks the AI for a Plus reader's picks and keeps them; `refresh` puts aside the ones kept. `agree` first records the reader's
 * one-time yes to AI help: without one, core sends nothing.
 */
export async function askRecommendations(
  env: Env,
  userId: string,
  { refresh, agree }: { refresh: boolean; agree: boolean },
) {
  const db = createDb(env.DB);
  if (agree) await profilesRepo.recordAiConsent(db, userId);
  await getRecommendations(db, userId, {
    caller: anthropicStructured(env),
    kv: env.APP_KV ?? null,
    refresh,
  });
}

const suggestedKey = (userId: string) => `today-suggested:${userId}`;

/** What is kept in APP_KV under one reader, for the deletion of their account. */
export const recommendationKeys = (userId: string) => [recsKey(userId), suggestedKey(userId)];

/** How long Today keeps a reader's suggestions: the ranking reads the whole catalog, and a first screen should not on every visit. */
const SUGGESTED_TTL_S = 6 * 60 * 60;

/**
 * Books for Today's "You might like", ranked from the reader's own shelves and ratings. No AI is asked, so the first screen spends
 * none of their allowance. Kept per reader for six hours; a failure gives none, since the row is an extra.
 */
export async function suggestedBooks(env: Env, userId: string): Promise<Recommendation[]> {
  const key = suggestedKey(userId);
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
    logEvent("suggestions_failed", { error: errorMessage(error) }, { level: "warn" });
    return [];
  }
}
