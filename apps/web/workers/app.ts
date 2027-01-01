// Steps in order: refuse the Carrel key off its prefix, Carrel's site API (/api/carrel/v1), then the connector
// (mcp-step.ts) and Foxing's Hono app
// (/api/auth, /api/v1, reader assets, pictures); anything it has no route for passes to the page (React Router).
// aislop-ignore-next-line ai-slop/hallucinated-import -- a Workers built-in, not an npm package
import { exports as workerExports, WorkerEntrypoint } from "cloudflare:workers";
import { kvPageRecord, trackPageDates } from "@drdustinedwards/site-helpers/lastmod";
import { markdownPath, prefersMarkdown } from "@drdustinedwards/site-helpers/llms";
import { markdownCopies } from "@drdustinedwards/site-helpers/markdown-copy";
import { standardFiles } from "@drdustinedwards/site-helpers/files";
import { d1SiteApiStore, tombstoned } from "@dustinedwards/site-api/store";
import { ACCESS_LOGOUT_PATH, adminEmails, withAdminIdle } from "@dustinedwards/site-runtime/access";
import { ADMIN_LIST_PATH, adminListResponse } from "@dustinedwards/site-runtime/access-drift";
import type { CronJob } from "@dustinedwards/site-runtime/cron";
import { tickerFor } from "@dustinedwards/site-runtime/cron-lock/durable-object";
import { recordPurge } from "@dustinedwards/site-runtime/edge-cache";
import { errorMessage, logEvent } from "@dustinedwards/site-runtime/log";
import { pruneNotFound } from "@dustinedwards/site-runtime/not-found";
import { pruneAuthEvents, pruneExpiredAuth } from "@dustinedwards/site-runtime/sign-in";
import {
  defineSite,
  siteRenderer,
  siteWorker,
  type FetchHandler,
} from "@dustinedwards/site-runtime/worker";
import {
  billing,
  connectionsDomain,
  createDb,
  adminRepo,
  endPaidTime,
  finishEndedReads,
  leaderDomain,
  orderEvents,
  type ordersDomain,
  releasesDomain,
  renderMemoRepo,
  keptRecordsRepo,
  socialRepo,
  bookClubsDomain,
  postPhotos,
  sweepUploads,
  video,
  videoRooms,
} from "@foxing/core";
import type { ServerBuild } from "react-router";
import { FOX, GROUND } from "../app/lib/brand";
import { HELLO_EMAIL, SITE_ORIGIN } from "../app/lib/origins";
import {
  carrelKeyOffPrefix,
  carrelStep,
  runCarrelMaintenance,
} from "../app/lib/carrel/site-api.server";
import { INDEXNOW_KEY } from "../app/lib/indexnow";
import { ROBOTS_DISALLOW, SITE_NAME } from "../app/lib/seo";
import { FONT_PRELOADS } from "../app/lib/preloads";
import { operatorTools } from "../app/lib/operator.server";
import {
  runBackup,
  runCoversBackup,
  runMediaBackup,
  runReaderBackup,
} from "../app/lib/backup.server";
import { runClubPicks } from "../app/lib/club-picks.server";
import { CRON_TRIGGERS, type CronJobName } from "../app/lib/cron-jobs";
import { NO_PREFETCH } from "../app/lib/prefetch";
import { VIA_COOKIE } from "../app/lib/signup-source";
import { listingVia } from "../app/lib/signup-source.server";
import { PAGE_DATES_KEY, TRACKED_PAGES } from "../app/lib/page-dates";
import { problemResponse } from "@dustinedwards/site-runtime/http-errors";
import {
  enqueueCompanionCache,
  enqueueFactCheck,
  queue,
  type CacheJobMessage,
} from "./companion-jobs";
import { runPushSweep, runSteps } from "./sweeps";
import { hono, under } from "./hono-step";
import { mcp } from "./mcp-step";
import { withSecurityHeaders } from "./security-headers";

// Public surfaces: an anonymous GET goes to the Renderer, whose shared responses the Workers cache stores. Writers' cards follow
// their own edits, which purge nothing, so that page is drawn each time.
const PUBLIC_EXACT = new Set<string>([
  "/sitemap.xml",
  ...TRACKED_PAGES.filter((path) => path !== "/writers"),
]);
// A route under one of these that sends no shared headers stays uncached (a club's year, the form for a new one).
const PUBLIC_PREFIXES = [
  "/books",
  "/authors",
  "/awards",
  "/picks",
  "/journal",
  "/search",
  "/og",
  "/clubs",
];

const isPublicPath = (pathname: string) =>
  PUBLIC_EXACT.has(pathname) || PUBLIC_PREFIXES.some((prefix) => under(pathname, prefix));

const serverBuild = () => import("virtual:react-router/server-build") as Promise<ServerBuild>;

const CRON_RUNS: Record<CronJobName, (env: Env) => Promise<unknown>> = {
  backup: runBackup,
  "media-backup": runMediaBackup,
  "covers-backup": runCoversBackup,
  "reader-backup": runReaderBackup,
  "prune-404": (env) => pruneNotFound(env.DB),
  "prune-auth-events": (env) => pruneAuthEvents(env.DB),
  "prune-activity": (env) =>
    runSteps({
      activity: () => socialRepo.pruneActivityAndNotices(createDb(env.DB)),
      "closed clubs": () => bookClubsDomain.clearClosedClubs(createDb(env.DB)),
      "old records": () => keptRecordsRepo.sweepRecords(createDb(env.DB)),
      connections: () => connectionsDomain.sweepConnections(createDb(env.DB)),
      "journal versions": () => adminRepo.pruneJournalVersions(createDb(env.DB)),
    }),
  "sweep-withdrawn-releases": (env) =>
    releasesDomain.sweepWithdrawnReleases(createDb(env.DB), env.MEDIA),
  "push-sweep": runPushSweep,
  "upload-sweep": (env) =>
    runSteps({
      uploads: () => sweepUploads(createDb(env.DB), env.MEDIA),
      "post photos": () => postPhotos.sweepPostPhotos(createDb(env.DB), env.MEDIA),
    }),
  "room-sweep": (env) => videoRooms.closeEndedRooms(createDb(env.DB), video.roomClient(env)),
  "site-api-maintenance": runCarrelMaintenance,
  "companion-cache": enqueueCompanionCache,
  "companion-fact-check": enqueueFactCheck,
  "prune-expired-auth": (env) => pruneExpiredAuth(env.DB),
  "page-dates": runPageDates,
  "club-picks": (env) => runClubPicks(env),
  "payment-sweep": (env) =>
    withMoney(env, async (m) =>
      Object.assign(
        {},
        ...(await runSteps({
          payments: () => orderEvents.sweepPayments(m),
          "ended reads": async () => ({ readsFinished: await finishEndedReads(m) }),
          "paid time": async () => ({ paidTimeEnded: await endPaidTime(m.db) }),
        })),
      ),
    ),
  "payment-compare": (env) => withMoney(env, orderEvents.compareWithStripe),
  "leader-payouts": (env) => withMoney(env, leaderDomain.payLeaders),
};

/** The money jobs talk to Stripe; until its secrets are set there is nothing for them to do. */
function withMoney<T>(env: Env, job: (m: ordersDomain.Money) => Promise<T>) {
  const stripe = billing.stripeSettings(env);
  if (!stripe) return Promise.resolve({ skipped: "Stripe is not set up" });
  return job({ db: createDb(env.DB), client: billing.createStripeBilling(stripe) });
}

const withRun =
  (env: Env) =>
  (job: (typeof CRON_TRIGGERS)[keyof typeof CRON_TRIGGERS][number]): CronJob => ({
    ...job,
    run: () => CRON_RUNS[job.name](env),
  });

function cronJobs(env: Env): CronJob[] {
  return Object.values(CRON_TRIGGERS).flat().map(withRun(env));
}

function cronLists(env: Env): Record<string, CronJob[]> {
  return Object.fromEntries(
    Object.entries(CRON_TRIGGERS).map(([cron, jobs]) => [cron, jobs.map(withRun(env))]),
  );
}

// Must be a named export of the entry module so the runtime can instantiate it for CLUB_ROOM.
export { ClubRoom } from "./club-room";
export { RateLimiter } from "@dustinedwards/site-runtime/rate-limit/durable-object";
export { CronLock } from "@dustinedwards/site-runtime/cron-lock/durable-object";
export class CronTicker extends tickerFor((env: Env) => cronLists(env)) {}

async function runPageDates(env: Env) {
  // A cron has no request context; the gateway reads the Renderer from ctx.exports, so the Worker's own loopback goes there.
  const ctx = {
    waitUntil() {},
    passThroughOnException() {},
    props: {},
    exports: workerExports,
  } as unknown as ExecutionContext;
  const store = kvPageRecord(env.APP_KV, PAGE_DATES_KEY);
  return trackPageDates({
    paths: [...TRACKED_PAGES],
    read: async (path) => {
      const response = await worker.fetch(
        new Request(`${SITE_ORIGIN}${markdownPath(path)}`),
        env,
        ctx,
      );
      return response.ok ? response.text() : null;
    },
    ...store,
  });
}

// Prelum's markdownCopies: public pages answer Accept: text/markdown and at path + .md; only signed-out-readable
// pages are in llms-full.txt.
const COPIED = new Set<string>(TRACKED_PAGES);
const COPIED_UNDER = ["/awards/", "/picks/", "/journal/", "/books/", "/authors/"];
const CATALOG = ["/books/", "/authors/"];
/** A legal page's sections are a numbered list and carry their numbers in their headings: a copy keeps only the headings'. */
const forCopy = (handler: FetchHandler<Env>): FetchHandler<Env> => {
  return async (request, env, ctx) => {
    const page = await handler(request, env, ctx);
    // markdownCopies asks for the page it copies with exactly this.
    if (request.headers.get("Accept") !== "text/html" && !prefersMarkdown(request)) return page;
    return new HTMLRewriter()
      .on(".cap-legal-sections, .cap-legal-sections > li", {
        element: (list) => void list.removeAndKeepContent(),
      })
      .transform(page);
  };
};
const withMarkdownCopies = (handler: FetchHandler<Env>) =>
  markdownCopies(forCopy(handler), {
    origin: SITE_ORIGIN,
    siteMarkdown: false,
    llmsFullSkip: (path) => CATALOG.some((prefix) => path.startsWith(prefix)),
    skip: (path) =>
      path === "/journal/rss.xml" ||
      path.startsWith("/journal/tag/") ||
      !(COPIED.has(path) || COPIED_UNDER.some((prefix) => path.startsWith(prefix))),
  });

const ADMIN_PAGES = "/admin";
const ADMIN_API = "/api/v1/admin";

// An idle admin is signed out of Access. A fetch() would follow the logout redirect and read its 200 as success, so
// an API answers 401 instead. The admin MCP's service-binding calls carry no Access token and skip the check.
async function withAdminIdleSignOut(request: Request, env: Env, handle: () => Promise<Response>) {
  const res = await withAdminIdle(request, handle, {
    prefixes: [ADMIN_PAGES, ADMIN_API],
    secret: env.ADMIN_IDLE_SECRET,
  });
  const { pathname } = new URL(request.url);
  if (res.status !== 302 || res.headers.get("Location") !== ACCESS_LOGOUT_PATH) return res;
  if (!under(pathname, ADMIN_API)) return res;
  const idle = problemResponse({
    status: 401,
    code: "admin_idle",
    detail: "You were signed out after an hour without activity. Reload the page to sign in.",
  });
  const cleared = res.headers.get("Set-Cookie");
  if (cleared) idle.headers.append("Set-Cookie", cleared);
  return withSecurityHeaders(idle, request);
}

// Hashed admin list for the daily Access drift check: only a service-token GET gets it, else 404. Outside the idle sign-out.
async function adminList(request: Request, env: Env): Promise<Response> {
  const res = await adminListResponse(request, env, { admins: adminEmails(env) });
  return withSecurityHeaders(res, request);
}

const SHOP_HOST = "shop.foxing.app";
const shopPath = (pathname: string) =>
  pathname === "/" ? "/shop" : under(pathname, "/shop") ? pathname : `/shop${pathname}`;

const site = defineSite<Env>({
  name: "Foxing",
  serverBuild,
  mode: import.meta.env.MODE,
  withSecurityHeaders,
  // Every HTML page leaves with no-transform, so the edge edits none and each keeps its ETag; a public page writes the
  // Web Analytics beacon itself (app/root.tsx).
  untransformedPages: true,
  securityContact: HELLO_EMAIL,
  canonical: { host: "foxing.app" },
  files: standardFiles({
    origin: SITE_ORIGIN,
    disallow: ROBOTS_DISALLOW,
    indexNowKey: INDEXNOW_KEY,
    ai: { name: "Foxing", contact: HELLO_EMAIL },
    manifest: { name: SITE_NAME, themeColor: FOX, backgroundColor: GROUND },
  }),
  speculationExclude: NO_PREFETCH,
  operator: (env) => operatorTools(env, () => cronJobs(env)),
  steps: [carrelKeyOffPrefix, carrelStep, mcp, hono],
  cacheable: (_request, url) => isPublicPath(url.pathname),
  publicCookies: [VIA_COOKIE],
  preloads: [...FONT_PRELOADS],
  // A Journal post Carrel deleted or trashed answers 410 (gone_paths); an API's 404 stays one.
  onNotFound: (response, request, env) => {
    const { pathname } = new URL(request.url);
    return pathname.startsWith("/api/")
      ? response
      : tombstoned(response, pathname, d1SiteApiStore(env.DB));
  },
  wrap: (handler) => {
    const copies = withMarkdownCopies(handler);
    return async (request, env, ctx) => {
      const { hostname, pathname, search } = new URL(request.url);
      // The shop's own address: the shop lives on foxing.app, where the account, cart and payments are.
      if (hostname === SHOP_HOST)
        return withSecurityHeaders(
          Response.redirect(`${SITE_ORIGIN}${shopPath(pathname)}${search}`, 301),
          request,
        );
      return pathname === ADMIN_LIST_PATH
        ? adminList(request, env)
        : withAdminIdleSignOut(request, env, async () =>
            listingVia.remember(request, await copies(request, env, ctx)),
          );
    };
  },
  cron: (env) => cronLists(env),
});

/** The cacheable entrypoint (`exports`): public pages the Workers cache stores, called only by the gateway. */
export class Renderer extends siteRenderer(WorkerEntrypoint<Env>, site) {
  /**
   * Every purge of the stored pages also drops the stored renders (renderMemoRepo.purgeRenderMemo raises their generation), so
   * one is never fresher than a page: the pages are purged after any accepted write, a cron's schedule change or a media change.
   * A generation that cannot be raised is tried twice, then logged as an error and recorded as a failed purge (/health shows
   * it); the edge purge still runs, and the purge answers false.
   */
  override async purgePages(why: string, tags?: string[]): Promise<boolean | null> {
    let raised = false;
    for (let attempt = 0; attempt < 2 && !raised; attempt++) {
      try {
        await renderMemoRepo.purgeRenderMemo(createDb(this.env.DB), Date.now());
        raised = true;
      } catch (error) {
        if (attempt === 1)
          logEvent(
            "render-memo-purge-failed",
            { why, error: errorMessage(error) },
            { level: "error" },
          );
      }
    }
    const purged = await super.purgePages(why, tags);
    if (!raised) await recordPurge(this.env.APP_KV, why, false);
    return raised ? purged : false;
  }
}

// The queue consumer goes in beside the shared fetch and cron, so Sentry (site-runtime ./sentry) wraps it too.
const worker = siteWorker(site, { queue });

export default worker satisfies ExportedHandler<Env, CacheJobMessage>;
