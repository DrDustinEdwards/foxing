import type { AffiliateConfig } from "@foxing/core";
import { createDb, localYear } from "@foxing/core";
import { PRIVATE_PAGE_HEADERS, publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import type { RouterContextProvider } from "react-router";
import { cloudflareContext } from "~/context";

export function loaderBase(context: Readonly<RouterContextProvider>, request: Request) {
  const { env, ctx } = context.get(cloudflareContext);
  return {
    env,
    ctx,
    db: createDb(env.DB, env.APP_KV),
    origin: new URL(request.url).origin,
  };
}

export function affiliateConfig(env: Env): AffiliateConfig {
  return {
    amazonTag: env.AMAZON_ASSOC_TAG || null,
    bookshopId: env.BOOKSHOP_AFFILIATE_ID || null,
  };
}

/** The year an address names, or null when it names none. 404 for one that is not a year yet anywhere (UTC+14 is first). */
export function yearParam(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const year = /^\d{4}$/.test(raw) ? Number(raw) : 0;
  if (year < 2000 || year > localYear(Date.now(), "Pacific/Kiritimati"))
    throw new Response("Not found", { status: 404 });
  return year;
}

// Presets of site-runtime's publicPageHeaders: stored at the edge for `freshSeconds`, then stale for `staleSeconds`, tagged "pages" so Carrel's and the admin API's writes purge it.

export const catalogPageHeaders = () =>
  publicPageHeaders({ freshSeconds: 3600, staleSeconds: 86400 });
export const staticPageHeaders = () =>
  publicPageHeaders({ freshSeconds: 3600, staleSeconds: 604800 });
export const listingPageHeaders = () =>
  publicPageHeaders({ freshSeconds: 600, staleSeconds: 86400 });

/**
 * A club page's headers: stored for a signed-out reader, private when it is one person's own. A minute and no stale copy, since a
 * club's own writes purge nothing and one taken off the list must not stay up.
 */
export const clubPageHeaders = (personal: boolean): Record<string, string> =>
  personal ? PRIVATE_PAGE_HEADERS : publicPageHeaders({ freshSeconds: 60, staleSeconds: 0 });
