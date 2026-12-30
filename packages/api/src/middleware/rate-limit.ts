// Rate limiting on site-runtime's RateLimiter Durable Object (exact fixed windows, site-runtime ./hono
// honoRateLimit), not the Workers ratelimit binding, which foxhound saw letting requests past the limit in
// production. Each class keys on the user id, or the edge address when signed out. Sign-in is limited by Better Auth
// itself (site-runtime ./sign-in, in the database). A counter that fails lets a request through, logged, unless it would
// spend AI money. With no binding at all (cloudflare.config.ts declares it for every run) every counted call is refused.
import { honoRateLimit } from "@dustinedwards/site-runtime/hono";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { Env } from "../types";

/**
 * `read` is for reads that cost a whole file or table; `sync` for a push, which may carry megabytes; `suggest` for the answers
 * asked for as a reader types, and a word looked up; `shop` for a checkout that needs no account, each one a request to Printful and to Stripe.
 */
const PER_MINUTE = { write: 60, read: 60, sync: 20, companion: 20, suggest: 240, shop: 10 };

export const rateLimit = (cls: keyof typeof PER_MINUTE) => {
  const counted = (onUnavailable: "allow" | "refuse") =>
    honoRateLimit<Context<Env>>({
      limiter: (c) => c.env.RATE_LIMITER,
      bucket: cls,
      rules: [{ limit: PER_MINUTE[cls], windowSeconds: 60 }],
      who: (c) => c.get("session")?.id,
      onUnavailable,
    });
  const [open, shut] = [counted("allow"), counted("refuse")];
  return createMiddleware<Env>(async (c, next) => {
    await (cls === "companion" || !c.env.RATE_LIMITER ? shut : open)(c, next);
  });
};
