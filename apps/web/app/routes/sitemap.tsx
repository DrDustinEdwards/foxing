import { kvPageRecord } from "@drdustinedwards/site-helpers/lastmod";
import { type SitemapEntry, sitemapResponse } from "@drdustinedwards/site-helpers/sitemap";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { isOpen, WRITERS_OPEN } from "@foxing/client/not-open";
import { catalogRepo, shop, sitemapClubs, views } from "@foxing/core";
import { submitIndexNowIfChanged } from "@drdustinedwards/site-helpers/indexnow";
import { INDEXNOW_KEY } from "~/lib/indexnow";
import { SITE_ORIGIN } from "~/lib/origins";
import { PAGE_DATES_KEY, TRACKED_PAGES } from "~/lib/page-dates";
import { absoluteUrl, journalSeriesPath, journalTagPath } from "~/lib/seo";
import { catalogPageHeaders, loaderBase } from "~/lib/loader.server";
import type { Route } from "./+types/sitemap";

const SITEMAP_HASH_KEY = "indexnow:sitemap-hash";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, env, ctx } = loaderBase(context, request);

  // A page not open to readers yet is not offered to a search engine.
  const merch = isOpen("shop") ? shop.shopSettings(env) : null;
  const [
    books,
    authors,
    awards,
    clubs,
    bookClubs,
    posts,
    tags,
    series,
    home,
    browse,
    writers,
    products,
    pageDates,
  ] = await Promise.all([
    catalogRepo.listSitemapBooks(db),
    catalogRepo.listSitemapAuthors(db),
    catalogRepo.listSitemapAwards(db),
    catalogRepo.listSitemapClubs(db),
    sitemapClubs(db),
    catalogRepo.listPublishedSlugs(db),
    catalogRepo.listSitemapTags(db),
    catalogRepo.listSitemapSeries(db),
    views.home(db),
    views.browse(db, {}),
    WRITERS_OPEN ? views.sitemapWriters(db) : [],
    // Printful's list, once the shop is open. A sitemap without it is better than none, and an empty shop is left out.
    merch
      ? shop.listProducts(merch.printfulToken).catch((err: unknown) => {
          logEvent("sitemap_shop_missing", { error: String(err) }, { level: "error" });
          return [];
        })
      : [],
    // The hubs and code-written pages have no row to date them: the daily page-dates job keeps the day each last changed.
    kvPageRecord(env.APP_KV, PAGE_DATES_KEY).load(),
  ]);
  const hub = (path: string) => ({ lastmod: pageDates?.[path]?.lastmod });
  const covers = (list: Array<{ coverUrl?: string | null } | null | undefined>) => {
    const urls = [...new Set(list.flatMap((b) => (b?.coverUrl ? [b.coverUrl] : [])))];
    return urls.length > 0 ? { images: urls } : {};
  };

  const urls: SitemapEntry[] = [
    ...TRACKED_PAGES.map((loc) => ({
      loc,
      ...hub(loc),
      ...(loc === "/"
        ? covers([home.pick?.book, ...home.books])
        : loc === "/books"
          ? covers(browse.books)
          : {}),
    })),
    ...books.map((b) => ({
      loc: `/books/${b.slug}`,
      lastmod: b.updatedAt,
      ...(b.coverUrl ? { images: [b.coverUrl] } : {}),
    })),
    ...authors.map((a) => ({ loc: `/authors/${a.slug}`, lastmod: a.updatedAt })),
    ...awards.map((a) => ({ loc: `/awards/${a.slug}`, lastmod: a.updatedAt })),
    ...clubs.map((c) => ({ loc: `/picks/${c.slug}`, lastmod: c.updatedAt })),
    ...writers.map((w) => ({ loc: `/writers/${w.username}`, lastmod: w.updatedAt })),
    // Listed book clubs: the only club pages a search engine is let into.
    ...bookClubs.map((c) => ({ loc: `/clubs/${c.slug}`, lastmod: c.updatedAt })),
    ...posts.map((p) => ({
      loc: `/journal/${p.slug}`,
      lastmod: p.updatedAt,
    })),
    ...tags.map((t) => ({ loc: journalTagPath(t.tag), lastmod: t.updatedAt })),
    ...(products.length > 0
      ? ["/shop", ...products.map((p) => `/shop/item/${p.id}`)].map((loc) => ({ loc }))
      : []),
    ...series.map((s) => ({
      loc: journalSeriesPath(s.series),
      lastmod: s.updatedAt,
    })),
  ];

  // IndexNow pings only when the URL set changed (Prelum keeps its hash in KV) and never blocks the response; a Carrel publish submits its own post.
  const postLocs = new Set(posts.map((p) => `/journal/${p.slug}`));
  const pingUrls = urls.filter((u) => !postLocs.has(u.loc));
  ctx.waitUntil(
    submitIndexNowIfChanged({
      kv: env.APP_KV,
      hashKey: SITEMAP_HASH_KEY,
      origin: SITE_ORIGIN,
      key: INDEXNOW_KEY,
      urls: pingUrls.map((u) => absoluteUrl(u.loc)),
      from: request.url,
    }),
  );

  return sitemapResponse(
    urls.map((u) => ({ ...u, loc: absoluteUrl(u.loc) })),
    { headers: catalogPageHeaders() },
  );
}
