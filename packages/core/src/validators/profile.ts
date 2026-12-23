import { PROFILE_MAX, USERNAME_RE } from "@foxing/types";
import { z } from "zod";
import { diaryVisibility } from "../enums";
import { webUrl } from "./web-url";

export const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(USERNAME_RE, "Use 3 to 30 lowercase letters, numbers, or underscores.");

/** A real zone: streaks, statistics, and opening times are worked out in it. */
export const timezone = z
  .string()
  .max(64)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "unknown time zone");

export const onboardInput = z.object({
  username,
  displayName: z.string().trim().max(80).optional(),
  timezone: timezone.optional(),
  favoriteGenres: z.array(z.string().max(PROFILE_MAX.genre)).max(PROFILE_MAX.genres).optional(),
});
export type OnboardInput = z.infer<typeof onboardInput>;

export const updateMeInput = z
  .object({
    displayName: z.string().trim().max(80).nullable(),
    bio: z.string().max(PROFILE_MAX.bio).nullable(),
    avatarUrl: webUrl().nullable(),
    backdropUrl: webUrl().nullable(),
    favoriteGenres: z.array(z.string().max(PROFILE_MAX.genre)).max(PROFILE_MAX.genres).nullable(),
    timezone: timezone.nullable(),
  })
  .partial();
export type UpdateMeInput = z.infer<typeof updateMeInput>;

// profiles.visibility json prefs. profile/progress are binary (the resolver treats any
// non-"public" value as hidden); defaultAnnotation seeds a new annotation's audience and
// matches the annotation visibility ladder (no "club" -- that is contextual, not a default).
const profileVisibility = z.enum(["public", "private"]);
export const visibilityPrefsInput = z
  .object({
    profile: profileVisibility,
    progress: profileVisibility,
    defaultAnnotation: diaryVisibility,
  })
  .partial();

/** DELETE /account: each created club's takeover (a member's user id) or null to delete it; clubs left out get their suggested successor. */
export const deleteAccountInput = z.object({
  successors: z.record(z.string(), z.string().nullable()).default({}),
});
