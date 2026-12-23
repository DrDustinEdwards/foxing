// Profile gate for authenticated routes: a signed-in user with no profile row has not finished onboarding, so profile-dependent loaders send them to /onboarding. Loaders never self-fetch /api/v1: that loopback returns a 404 HTML page.
import { isAdminEmail } from "@dustinedwards/site-runtime/access";
import { createDb, type Db, profilesRepo } from "@foxing/core";
import { redirect } from "react-router";
import type { RouterContextProvider } from "react-router";
import { cloudflareContext } from "~/context";
import { sessionUserFromRequest } from "./auth.server";
import { signInFrom } from "./sign-in-path";

interface SessionUser {
  id: string;
  email: string;
}

/** The reader's profile; one who has none has not finished onboarding, which brings them back to this address. */
async function profileOf(env: Env, db: Db, user: SessionUser, request: Request) {
  const row = await profilesRepo.getProfileById(db, user.id);
  if (!row) throw redirect(signInFrom(request, "/onboarding"));
  // Admin is the ADMIN_EMAIL and CO_OWNER_EMAILS setting (site-runtime isAdminEmail), never the stored row.
  return { ...row, isAdmin: isAdminEmail(env, user.email) };
}

/** What a signed-in page starts from: the reader, their profile, the database, and the Worker's bindings. */
export async function requireProfile(context: Readonly<RouterContextProvider>, request: Request) {
  const { env } = context.get(cloudflareContext);
  const user: SessionUser | null = await sessionUserFromRequest(request, env);
  if (!user) throw redirect(signInFrom(request));
  const db = createDb(env.DB, env.APP_KV);
  return { env, db, user, profile: await profileOf(env, db, user, request) };
}

/** What a page anyone may open starts from: the database, the reader's id if there is a reader, and the address asked for. */
export async function openPage(context: Readonly<RouterContextProvider>, request: Request) {
  const { env } = context.get(cloudflareContext);
  const db = createDb(env.DB, env.APP_KV);
  const user = await sessionUserFromRequest(request, env);
  const reader = user && { user, profile: await profileOf(env, db, user, request) };
  const url = new URL(request.url);
  return {
    env,
    db,
    reader,
    userId: reader?.user.id ?? null,
    url,
    // What a link-only page is opened with by a person who is not in it.
    code: url.searchParams.get("code") ?? undefined,
  };
}
