import {
  aiOutcomeCheck,
  authSpikeCheck,
  durableObjectCheck,
  emailCheck,
  imagesCheck,
  kvCheck,
  queueCheck,
  r2Check,
  siteHealthResponse,
} from "@dustinedwards/site-runtime/health";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { adminRepo, type catalogHealthDomain } from "@foxing/core";
import { loaderBase } from "~/lib/loader.server";
import { backupStatus } from "~/lib/backup.server";
import { CRON_WATCHED } from "~/lib/cron-jobs";
import { COVER_ORIGIN } from "~/lib/origins";
import type { Route } from "./+types/health";

const CATALOG_DATA_KEY = "health:catalog-data";
const OK = "ok";
/** Wrong data a person must fix; the other catalog checks are gaps. */
const WATCHED = new Set<catalogHealthDomain.CatalogCheck>([
  "invalid_isbn",
  "isbn_mismatch",
  "duplicate_isbn",
  "bad_retailer_link",
]);

// GET /health: site-runtime's siteHealthResponse. FAIL LEVEL IS D1 ALONE (without it no page, sign-in or API answer works);
// everything else only warns because the catalog still renders. durableObjectCheck, queueCheck and emailCheck send
// nothing, so none is billed. `sha` is the deployed commit from CI's DEPLOY_SHA (a manual deploy has none).
export function loader({ context, request }: Route.LoaderArgs) {
  const { env, db } = loaderBase(context, request);
  return siteHealthResponse(env, {
    backup: () => backupStatus(env),
    jobs: [...CRON_WATCHED],
    checks: [
      r2Check("media", env.MEDIA),
      r2Check("covers", env.COVERS),
      kvCheck("kv", env.APP_KV),
      imagesCheck("images", env.IMAGES),
      emailCheck("email", env.EMAIL),
      queueCheck("companion-queue", env.COMPANION_CACHE_QUEUE),
      aiOutcomeCheck("companion", env.APP_KV),
      aiOutcomeCheck("alt-text", env.APP_KV),
      durableObjectCheck("club-room", env.CLUB_ROOM),
      durableObjectCheck("rate-limiter", env.RATE_LIMITER),
      authSpikeCheck(env.DB),
      {
        name: "catalog-data",
        // The check reads every book, so the monitor's polls share one result an hour.
        run: async () => {
          const cached = await env.APP_KV.get(CATALOG_DATA_KEY);
          if (cached === OK) return;
          if (cached) throw new Error(cached);
          // A check that could not run is kept too, for five minutes, so a failing one is not run again on every poll.
          const health = await adminRepo
            .getCatalogHealth(db, { coverOrigin: COVER_ORIGIN, skipAiText: true })
            .catch((error: unknown) => {
              logEvent("catalog_check_failed", { error }, { level: "warn" });
              return null;
            });
          const problem = health
            ? health.checks
                .filter((c) => c.count > 0 && WATCHED.has(c.check))
                .map((c) => c.check)
                .join(", ")
            : "the check could not run";
          await env.APP_KV.put(CATALOG_DATA_KEY, problem || OK, {
            expirationTtl: health ? 3600 : 300,
          });
          if (problem) throw new Error(problem);
        },
      },
    ].map((check) => ({ ...check, level: "warn" as const })),
  });
}
