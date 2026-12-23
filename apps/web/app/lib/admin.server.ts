// Admin gate for /admin/* loaders: requireProfile, then the admin list and Cloudflare Access. A non-admin goes to /today; anonymous and un-onboarded users are handled upstream.
import { createDb } from "@foxing/core";
import { parsePage } from "capsomer/behavior/pagination";
import { redirect, type RouterContextProvider } from "react-router";
import { cloudflareContext } from "~/context";
import { accessAdmin } from "@dustinedwards/site-runtime/access";
import { type ProfileContext, requireProfile } from "./profile.server";

export async function requireAdmin(env: Env, request: Request): Promise<ProfileContext> {
  const ctx = await requireProfile(env, request);
  if (!ctx.profile.isAdmin) throw redirect("/today");
  // Access must have signed this request for the admin's own email, so an Access session never stands in for another account.
  if (!(await accessAdmin(request, env, { admins: [ctx.user.email] }))) {
    throw new Response("Sign in through Cloudflare Access.", { status: 403 });
  }
  return ctx;
}

/** The admin gate plus the plain D1 handle every /admin loader reads with. */
export async function adminLoaderBase(context: Readonly<RouterContextProvider>, request: Request) {
  const { env } = context.get(cloudflareContext);
  await requireAdmin(env, request);
  return { env, db: createDb(env.DB) };
}

const ROWS = 50;

/** One page of an /admin list: the address holds the search and the page, and one row more than it shows says whether another follows. */
export async function adminPage<T>(
  request: Request,
  read: (page: { q?: string; limit: number; offset: number }) => Promise<T[]>,
) {
  const params = new URL(request.url).searchParams;
  const q = params.get("q")?.trim() ?? "";
  const page = parsePage(params.get("page"));
  const rows = await read({ q: q || undefined, limit: ROWS + 1, offset: (page - 1) * ROWS });
  return { q, page, rows: rows.slice(0, ROWS), hasNext: rows.length > ROWS };
}
