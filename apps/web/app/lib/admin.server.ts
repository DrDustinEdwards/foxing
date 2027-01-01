// Admin gate for /admin/* loaders: requireProfile, then the admin list and Cloudflare Access. A non-admin goes to /today; anonymous and un-onboarded users are handled upstream.
import { parsePage } from "capsomer/behavior/pagination";
import { redirect, type RouterContextProvider } from "react-router";
import { accessAdmin } from "@dustinedwards/site-runtime/access";
import { requireProfile } from "./profile.server";

/** What every /admin loader starts from, once the gate has let them in. */
export async function requireAdmin(context: Readonly<RouterContextProvider>, request: Request) {
  const base = await requireProfile(context, request);
  // A suspended admin is no admin: the API refuses their writes, and the pages are closed to them too.
  if (!base.profile.isAdmin || base.profile.isSuspended) throw redirect("/today");
  // Access must have signed this request for the admin's own email, so an Access session never stands in for another account.
  if (!(await accessAdmin(request, base.env, { admins: [base.user.email] }))) {
    throw new Response("Sign in through Cloudflare Access.", { status: 403 });
  }
  return base;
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
