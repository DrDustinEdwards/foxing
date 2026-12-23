// Profile gate for authenticated routes: a signed-in user with no profile row has not finished onboarding, so profile-dependent loaders send them to /onboarding. Loaders never self-fetch /api/v1: that loopback returns a 404 HTML page.
import type { SignedInProfile } from "@foxing/core";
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

export interface ProfileContext {
  user: SessionUser;
  profile: SignedInProfile;
}

const readers = new WeakMap<Request, ReturnType<typeof lookUp>>();

async function lookUp(env: Env, request: Request) {
  const user = await sessionUserFromRequest(request, env);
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

/** For a page a signed-out visitor may open: the reader, or null. */
async function optionalProfile(env: Env, request: Request): Promise<ProfileContext | null> {
  const reader = await readerOf(env, request);
  if (!reader) return null;
  if (!reader.profile) throw redirect("/onboarding");
  return { user: reader.user, profile: reader.profile };
}

export async function requireProfile(env: Env, request: Request): Promise<ProfileContext> {
  const reader = await optionalProfile(env, request);
  if (!reader) throw redirect(signInFrom(request));
  return reader;
}

/** What a page anyone may open starts from: the database, the reader's id if there is a reader, and the address asked for. */
export async function openPage(context: Readonly<RouterContextProvider>, request: Request) {
  const { env } = context.get(cloudflareContext);
  const reader = await optionalProfile(env, request);
  const url = new URL(request.url);
  return {
    env,
    db: createDb(env.DB),
    reader,
    userId: reader?.user.id ?? null,
    url,
    // What a link-only page is opened with by a person who is not in it.
    code: url.searchParams.get("code") ?? undefined,
  };
}
