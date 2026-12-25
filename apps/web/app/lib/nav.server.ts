// Nav identity for the signed-in shell, resolved in the root loader. Safe to SSR because the Worker bypasses the edge
// cache whenever a better-auth cookie is present. Reads run in-process via core (loaders never self-fetch /api/v1).
import { createDb, goalsRepo, localYear, views, vocabularyRepo } from "@foxing/core";
import { readerOf } from "./profile.server";

export interface NavUser {
  username: string;
  displayName: string;
  avatarUrl: string | null;
  subscriptionTier: "free" | "plus";
  /** They have subscribed to Plus before, so its free trial is not for them. */
  hadPlus: boolean;
  isAdmin: boolean;
  stats: {
    booksThisYear: number;
    dayStreak: number;
    highlights: number;
  };
  vocabularyToMaster: number;
}

/** The signed-in nav identity, or null for anonymous or not-yet-onboarded users (page loaders route those to /onboarding). */
export async function getNavUser(env: Env, request: Request): Promise<NavUser | null> {
  const reader = await readerOf(env, request);
  if (!reader?.profile) return null;
  const { user, profile } = reader;
  const db = createDb(env.DB);

  const year = localYear(Date.now(), profile.timezone);
  const [streak, booksThisYear, vocabularyToMaster] = await Promise.all([
    views.streak(db, user.id),
    goalsRepo.countFinishedInPeriod(db, user.id, { periodType: "year", year }),
    vocabularyRepo.countWords(db, user.id, false),
  ]);

  return {
    username: profile.username,
    displayName: profile.displayName ?? profile.username,
    avatarUrl: profile.avatarUrl,
    subscriptionTier: profile.subscriptionTier === "plus" ? "plus" : "free",
    hadPlus: !!profile.subscriptionStatus,
    isAdmin: profile.isAdmin,
    stats: {
      booksThisYear,
      dayStreak: streak.currentStreak,
      highlights: streak.totalHighlights,
    },
    vocabularyToMaster,
  };
}
