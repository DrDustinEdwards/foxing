// Attaches the profile (tier, timezone, suspension); a suspended reader's writes are a 403, but for the ways out: stopping a charge,
// leaving, blocking, turning email off, no longer sharing an address with a writer, taking a phone or a connected app off the
// account and erasing the account are theirs whatever they did.
import { createMiddleware } from "hono/factory";
import { isAdminEmail } from "@dustinedwards/site-runtime/access";
import { profilesRepo } from "@foxing/core";
import { errors } from "../error";
import type { Env } from "../types";

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const WAYS_OUT = [
  /^DELETE \/(account|reads\/[^/]+\/seats\/me|blocks\/[^/]+|push\/[^/]+|connections\/[^/]+)$/,
  /^POST \/(billing\/portal|orders\/[^/]+\/(cancel|refund)|blocks\/[^/]+)$/,
  /^PATCH \/(me\/notification-prefs|follows\/[^/]+)$/,
];

export const profileMw = createMiddleware<Env>(async (c, next) => {
  const session = c.get("session");
  if (!session) {
    c.set("profile", null);
    return next();
  }
  const row = await profilesRepo.getProfileById(c.get("db"), session.id);
  // Admin is the ADMIN_EMAIL and CO_OWNER_EMAILS setting (site-runtime isAdminEmail), for every check below.
  const profile = row && { ...row, isAdmin: isAdminEmail(c.env, session.email) };
  c.set("profile", profile);
  const asked = `${c.req.method} ${c.req.path.replace(/^\/api\/v1/, "")}`;
  if (
    profile?.isSuspended &&
    WRITE_METHODS.has(c.req.method) &&
    !WAYS_OUT.some((way) => way.test(asked))
  ) {
    throw errors.forbidden("Account suspended.");
  }
  await next();
});
