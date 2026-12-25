// Profile and onboarding routes; onboarding fires the profile.onboarded emission.
import { Hono } from "hono";
import { isUniqueViolation } from "@dustinedwards/site-runtime/d1";
import {
  assertAllowed,
  isAllowed,
  onboardInput,
  onboardProfile,
  plusRepo,
  type Profile,
  profilesRepo,
  updateMeInput,
  username as usernameSchema,
  visibilityPrefsInput,
  views,
} from "@foxing/core";
import type { Context } from "hono";
import { z } from "zod";
import { errors } from "../error";
import { parseJson, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

export const profileRoutes = new Hono<Env>();

/** The unique index is what says a name is taken. */
function usernameTaken(err: unknown): never {
  throw isUniqueViolation(err) ? errors.conflict("That username is taken.") : err;
}

/** The reader's own profile as the apps see it. */
const mine = async (c: Context<Env>, profile: Profile) =>
  views.myProfile(profile, (await plusRepo.plusOrder(c.get("db"), profile.id))?.provider ?? null);

profileRoutes.get("/me", async (c) => {
  const session = requireSession(c);
  const profile = c.get("profile");
  return c.json({
    user: { id: session.id, email: session.email },
    profile: profile && (await mine(c, profile)),
  });
});

profileRoutes.get("/me/onboarding", async (c) => {
  requireSession(c);
  return c.json(await views.onboarding(c.get("db")));
});

profileRoutes.post("/me/onboard", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  if (c.get("profile")) throw errors.conflict("Already onboarded.");
  const input = await parseJson(c, onboardInput);
  const profile = await onboardProfile(c.get("db"), session.id, input).catch(usernameTaken);
  return c.json({ profile: await mine(c, profile) }, 201);
});

profileRoutes.patch("/me", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  if (!c.get("profile")) throw errors.notFound("Onboard before editing your profile.");
  const patch = await parseJson(c, updateMeInput);
  assertAllowed(patch.displayName, patch.bio, ...(patch.favoriteGenres ?? []));
  const profile = await profilesRepo.updateProfile(c.get("db"), session.id, patch);
  return c.json({ profile: profile && (await mine(c, profile)) });
});

// Session-gated so it is not an open enumeration endpoint; the user's own username counts as available.
profileRoutes.get("/me/username-available", rateLimit("read"), async (c) => {
  requireSession(c);
  const parsed = usernameSchema.safeParse(c.req.query("username") ?? "");
  if (!parsed.success || !isAllowed(parsed.data)) return c.json({ available: false });
  const existing = await profilesRepo.getProfileByUsername(c.get("db"), parsed.data);
  const mine = c.get("profile")?.username;
  return c.json({ available: !existing || existing.username === mine });
});

profileRoutes.patch("/me/username", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  if (!c.get("profile")) throw errors.notFound("Onboard before editing your profile.");
  const { username } = await parseJson(c, z.object({ username: usernameSchema }));
  assertAllowed(username);
  const profile = await profilesRepo
    .updateUsername(c.get("db"), session.id, username)
    .catch(usernameTaken);
  return c.json({ profile: profile && (await mine(c, profile)) });
});

/** The reader's one-time yes to an AI model reading what they share before others see it (core domain/screen.ts). */
profileRoutes.post("/me/share-consent", rateLimit("write"), async (c) => {
  if (!c.get("profile")) throw errors.notFound("Onboard before editing your settings.");
  await profilesRepo.recordShareConsent(c.get("db"), requireSession(c).id);
  return c.json({ ok: true });
});

profileRoutes.patch("/me/visibility", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  if (!c.get("profile")) throw errors.notFound("Onboard before editing your settings.");
  const prefs = await parseJson(c, visibilityPrefsInput);
  await profilesRepo.setVisibilityPrefs(c.get("db"), session.id, prefs);
  return c.json({ ok: true });
});

// A non-public profile shows only enough identity to confirm the account exists, to everyone but its owner.
profileRoutes.get("/u/:username", async (c) => {
  const page = await views.profilePage(
    c.get("db"),
    c.req.param("username"),
    c.get("session")?.id ?? null,
  );
  if (!page) throw errors.notFound("Profile not found.");
  return c.json(page);
});
