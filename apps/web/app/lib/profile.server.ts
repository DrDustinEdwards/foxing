// Profile gate for authenticated routes: a signed-in user with no profile row has not finished onboarding, so profile-dependent loaders send them to /onboarding. Loaders never self-fetch /api/v1: that loopback returns a 404 HTML page.
import { isAdminEmail } from "@dustinedwards/site-runtime/access";
import { createDb, profilesRepo } from "@foxing/core";
import { redirect } from "react-router";
import type { RouterContextProvider } from "react-router";
import { cloudflareContext } from "~/context";
import { sessionUserFromRequest } from "./auth.server";
import { signInFrom } from "./sign-in-path";

interface SessionUser {
  id: string;
  email: string;
}

const readers = new WeakMap<Request, ReturnType<typeof lookUp>>();

async function lookUp(env: Env, request: Request) {
  const user: SessionUser | null = await sessionUserFromRequest(request, env);
  if (!user) return null;
  const row = await profilesRepo.getProfileById(createDb(env.DB), user.id);
  // Admin is the ADMIN_EMAIL and CO_OWNER_EMAILS setting (site-runtime isAdminEmail), never the stored row.
  return { user, profile: row ? { ...row, isAdmin: isAdminEmail(env, user.email) } : null };
}

/**
 * The person behind a request, and their profile once they have one. React Router hands every loader of a page the same Request, so
 * the root's and the page's share one look-up; the loaders that run after an action get a new one.
 */
export function readerOf(env: Env, request: Request) {
  let reader = readers.get(request);
  if (!reader) {
    reader = lookUp(env, request);
    readers.set(request, reader);
  }
  return reader;
}

/** The reader, or null when signed out; one with no profile has not finished onboarding, which brings them back to this address. */
async function onboarded(env: Env, request: Request) {
  const reader = await readerOf(env, request);
  if (!reader) return null;
  if (!reader.profile) throw redirect(signInFrom(request, "/onboarding"));
  return { user: reader.user, profile: reader.profile };
}

/** What a signed-in page starts from: the reader, their profile, the database, and the Worker's bindings. */
export async function requireProfile(context: Readonly<RouterContextProvider>, request: Request) {
  const { env } = context.get(cloudflareContext);
  const reader = await onboarded(env, request);
  if (!reader) throw redirect(signInFrom(request));
  return { env, db: createDb(env.DB, env.APP_KV), ...reader };
}

/** What a page anyone may open starts from: the database, the reader's id if there is a reader, and the address asked for. */
export async function openPage(context: Readonly<RouterContextProvider>, request: Request) {
  const { env } = context.get(cloudflareContext);
  const reader = await onboarded(env, request);
  const url = new URL(request.url);
  return {
    env,
    db: createDb(env.DB, env.APP_KV),
    reader,
    userId: reader?.user.id ?? null,
    url,
    // What a link-only page is opened with by a person who is not in it.
    code: url.searchParams.get("code") ?? undefined,
  };
}
