/// <reference types="node" />
// The Worker's configuration (cf 1, @cloudflare/vite-plugin 2). The D1 database's and KV namespace's ids stay out of git
// (public repo): CI's deploy sets FOXING_D1_DATABASE_ID and FOXING_KV_NAMESPACE_ID from the repository variables, and
// the placeholders stand in for a local build. Secrets are set with `cf workers secrets`, never here; app/env.d.ts names
// each one and says what it is for.
import { bindings, defineConfig, exports, triggers } from "cf/config";
import { existsSync, readFileSync } from "node:fs";
// Types the Durable Object bindings from the classes the Worker exports.
import * as entrypoint from "./workers/app.ts" with { type: "cf-worker" };

const ZERO_D1 = "00000000-0000-4000-8000-000000000000";
const ZERO_KV = "00000000000000000000000000000000";

// Local development and the pull request's browser check: cf reads from .dev.vars only the secrets the config declares, so
// each name in that file is declared, over a variable of the same name (BETTER_AUTH_URL on localhost). The deploy has no
// .dev.vars, and the live Worker keeps its secrets as they are set.
const devVars = new URL(".dev.vars", import.meta.url);
const local: object = existsSync(devVars)
  ? Object.fromEntries(
      Array.from(readFileSync(devVars, "utf8").matchAll(/^([A-Z][A-Z0-9_]*)=/gm), ([, name]) => [
        name,
        bindings.secret(),
      ]),
    )
  : {};

export default defineConfig({
  worker: {
    name: "foxing",
    entrypoint,
    compatibilityDate: "2026-12-22",
    // global_fetch_strictly_public: a Worker on a Custom Domain that fetches its own hostname gets a 522 (Cloudflare error
    // 522 docs); with it the site API webmention hook reads the live page through the public front door.
    compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
    // Run the gateway next to D1 (primary in ENAM). A page or API call waits on D1 round trips, each a few ms from there
    // instead of tens of ms or more from the visitor's colo. Static assets and stored pages are still served from the
    // visitor's colo; the Renderer and the cron read the nearest copy instead (site-runtime ./d1-session).
    placement: { region: "aws:us-east-1" },
    // ADDRESS: foxing.app and www.foxing.app, Custom Domains, and nowhere else. Cloudflare Access stands in front of
    // /admin and /api/v1/admin on foxing.app only, so the Worker has no workers.dev address and no preview URLs: there
    // the operator bearer alone would open the admin API from the internet.
    workersDev: false,
    previewUrls: false,
    domains: ["foxing.app", "www.foxing.app"],
    // Logs and traces: every invocation, stated so a change to either is a reviewed one.
    observability: {
      enabled: true,
      logs: { enabled: true, headSamplingRate: 1 },
      traces: { enabled: true, headSamplingRate: 1 },
    },
    // The public pages' edge cache (workers/app.ts, site-runtime ./edge-cache). The default export is the GATEWAY, cache
    // disabled, so it runs on every request: the APIs, auth, writes, media, reader assets and every signed-in request
    // answer there and are never stored. An anonymous GET of a public catalog page goes to the Renderer with its path and
    // query as the cache key, and the Renderer's responses are stored when a route marks them shared
    // (publicPageHeaders). Carrel's and the admin API's writes purge the "pages" tag. No `crossVersionCache`, so the
    // Worker version stays in the key and every deploy starts cold.
    cache: { enabled: true },
    // What each cron runs: app/lib/cron-jobs.ts. The queue is the companion cache pipeline: cron finds catalog books
    // missing a cached action and enqueues one message per book; the consumer generates and writes book_ai_cache rows
    // (packages/core/src/companion/cache-generator.ts). maxConcurrency keeps the 4 calls a book needs under the model's
    // rate limit; a rate-limited message waits a minute longer each attempt, so maxRetries leaves room for that.
    triggers: [
      triggers.scheduled({ schedule: "0 8 * * *" }),
      triggers.scheduled({ schedule: "*/5 * * * *" }),
      triggers.scheduled({ schedule: "17 3 * * *" }),
      triggers.scheduled({ schedule: "* * * * *" }),
      triggers.scheduled({ schedule: "0 9 * * *" }),
      triggers.queue({
        name: "foxing-companion-cache",
        maxBatchSize: 5,
        maxConcurrency: 2,
        maxRetries: 6,
      }),
    ],
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({ name: "foxing", id: process.env.FOXING_D1_DATABASE_ID || ZERO_D1 }),
      APP_KV: bindings.kv({ id: process.env.FOXING_KV_NAMESPACE_ID || ZERO_KV }),
      // The connector's sign-ins (app/lib/mcp/oauth.server.ts): the OAuth library asks for this name. The same namespace, under its own
      // key prefixes (client:, grant:, token:).
      OAUTH_KV: bindings.kv({ id: process.env.FOXING_KV_NAMESPACE_ID || ZERO_KV }),
      // Reader assets (exploded RWPM, under reader/) and the Journal's media library (under journal/, served at
      // /media/journal/..., app/lib/carrel/journal-media-adapter.server.ts) live in foxing-epubs. Nightly D1 dumps
      // (app/lib/backup.server.ts, under backups/json/) go to their own private bucket, never to a bucket served on a
      // public domain; the Journal library's earlier and deleted bytes are kept there too, under journal-media/.
      MEDIA: bindings.r2({ name: "foxing-epubs" }),
      COVERS: bindings.r2({ name: "foxing-covers" }),
      BACKUPS: bindings.r2({ name: "foxing-backups" }),
      // The Journal's media library: Cloudflare Images measures, turns, mirrors and shrinks its pictures (site-runtime
      // ./image editImage), and Claude Haiku 5.5 suggests their alt text and tags, straight at Anthropic with the secret
      // ANTHROPIC_API_KEY.
      IMAGES: bindings.images({}),
      // The deployed version's upload time, which /health's cron check uses to hold back a job that has not had its
      // first window since the deploy (app/routes/health.ts).
      CF_VERSION_METADATA: bindings.versionMetadata(),
      // The deployed commit for /health's `sha`: the deploy job's build reads GITHUB_SHA. Empty for a local build.
      DEPLOY_SHA: bindings.text<string>(process.env.GITHUB_SHA ?? ""),
      // The live layer: one ClubRoom Durable Object per club (fan-out only, never writes D1; workers/club-room.ts).
      // RATE_LIMITER is site-runtime's exact counter behind @foxing/api's rateLimit
      // (packages/api/src/middleware/rate-limit.ts) and Carrel's site API.
      CLUB_ROOM: bindings.durableObject({ worker: "foxing", exportName: "ClubRoom" }),
      RATE_LIMITER: bindings.durableObject({ worker: "foxing", exportName: "RateLimiter" }),
      CRON_LOCK: bindings.durableObject({ worker: "foxing", exportName: "CronLock" }),
      CRON_TICKER: bindings.durableObject({ worker: "foxing", exportName: "CronTicker" }),
      // The CSP report sink (site-runtime ./worker), 60 reports a minute per caller address, the network's one setting;
      // over it, or with no binding, a report is dropped (still 204). dei 7201, Foxhound 7718, Carrel 7703.
      CSP_REPORT_RATE_LIMIT: bindings.rateLimit({
        namespace: "7717",
        simple: { limit: 60, period: 60 },
      }),
      EMAIL: bindings.sendEmail({}),
      COMPANION_CACHE_QUEUE: bindings.queue({ name: "foxing-companion-cache" }),
      BETTER_AUTH_URL: bindings.text<string>("https://foxing.app"),
      EMAIL_FROM: bindings.text<string>("hello@foxing.app"),
      // The accounts the live browser tests sign in as (scripts/e2e-account.mjs), comma-separated and in lower case: no
      // admin is told of a report made of what they write, unless a child is at risk.
      TEST_ACCOUNTS: bindings.text<string>(
        "e2e@foxing.app,e2e-plus@foxing.app,e2e-b@foxing.app,e2e-c@foxing.app",
      ),
      // Stripe Tax: the live account has its head office and Texas registration. Stripe refuses every checkout that asks
      // for tax without a head office, so "off" for an account that has none.
      STRIPE_TAX: bindings.text<string>("on"),
      // Affiliate tags applied to buy links at render (public, not secret). Blank = no tag.
      AMAZON_ASSOC_TAG: bindings.text<string>(""),
      BOOKSHOP_AFFILIATE_ID: bindings.text<string>("134671"),
      // The most catalog books one cron run enqueues for cache generation. It is a ceiling, not a quota: only books
      // missing a cached action are enqueued, so once the catalog is cached the cost is just the new books. Measured
      // 2026-11-07: about $0.02 a book (4 Sonnet calls), so a full 200-book run is about $4.
      COMPANION_CACHE_BATCH_SIZE: bindings.text<string>("200"),
      ...local,
    },
    // The Durable Object classes already live as SQLite Durable Objects (the old `migrations` v1 to v3, now retired:
    // moving to `exports` needs no data migration). Gradual deploys are not offered for a Worker with these (Cloudflare
    // Docs, "Durable Objects Migrations"), so the deploy ships at 0.
    exports: {
      ClubRoom: exports.durableObject({ storage: "sqlite" }),
      RateLimiter: exports.durableObject({ storage: "sqlite" }),
      CronLock: exports.durableObject({ storage: "sqlite" }),
      CronTicker: exports.durableObject({ storage: "sqlite" }),
      default: exports.worker({ cache: { enabled: false } }),
      Renderer: exports.worker({ cache: { enabled: true } }),
    },
  },
});
