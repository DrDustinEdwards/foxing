import type * as W from "@foxing/types";
import type { Db } from "../db";
import * as catalogRepo from "../repositories/catalog";
import type { Profile } from "../repositories/profiles";
import { categoryEnabled, DEFAULT_DAILY_AT, PUSH_CATEGORIES } from "../domain/push";
import { isPublicPref } from "./visibility";
import { ms } from "./wire";

/** Stored visibility strings, read the way every surface reads them (isPublicPref), and annotations default to private. */
function visibility(v: Profile["visibility"]): W.MyProfile["visibility"] {
  const a = v?.defaultAnnotation;
  return {
    profile: isPublicPref(v?.profile) ? "public" : "private",
    progress: isPublicPref(v?.progress) ? "public" : "private",
    defaultAnnotation: a === "friends" || a === "public" ? a : "private",
  };
}

function notificationPrefs(prefs: Profile["notificationPrefs"]): W.MyProfile["notificationPrefs"] {
  return {
    categories: Object.fromEntries(PUSH_CATEGORIES.map((c) => [c, categoryEnabled(c, prefs)])),
    // An email copy follows its category unless the reader unsubscribed from it.
    emailCategories: Object.fromEntries(
      PUSH_CATEGORIES.map((c) => [c, prefs?.emailCategories?.[c] !== false]),
    ),
    emailCopies: prefs?.emailCopies === true,
    dailyAt: prefs?.dailyAt ?? DEFAULT_DAILY_AT,
    quietHours: prefs?.quietHours ?? null,
  };
}

export function myProfile(p: Profile): W.MyProfile {
  return {
    id: p.id,
    username: p.username,
    displayName: p.displayName,
    avatarUrl: p.avatarUrl,
    backdropUrl: p.backdropUrl,
    bio: p.bio,
    favoriteGenres: p.favoriteGenres ?? [],
    subscriptionTier: p.subscriptionTier === "plus" ? "plus" : "free",
    subscriptionStatus: p.subscriptionStatus,
    subscriptionPeriodEnd: ms(p.subscriptionPeriodEnd),
    timezone: p.timezone,
    visibility: visibility(p.visibility),
    notificationPrefs: notificationPrefs(p.notificationPrefs),
    createdAt: p.createdAt.getTime(),
  };
}

export function me(user: { id: string; email: string }, profile: Profile | null): W.Me {
  return { user: { id: user.id, email: user.email }, profile: profile ? myProfile(profile) : null };
}

export async function onboarding(db: Db): Promise<W.OnboardingPage> {
  const [starters, genres] = await Promise.all([
    catalogRepo.listStarterBooks(db, 6),
    catalogRepo.getGenreFacets(db, 12),
  ]);
  return { starters, genres };
}
