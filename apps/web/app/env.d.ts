// Secrets are set via `wrangler secret put`; they are not in wrangler.jsonc, so
// `wrangler types` does not include them. Augment the generated global Env.
// The secrets every site shares are site-runtime's SiteSecrets (./worker): MAINTENANCE, the admin list (ADMIN_EMAIL,
// CO_OWNER_EMAILS), Cloudflare Access (ACCESS_TEAM_DOMAIN, ACCESS_AUD, ACCESS_DEV_BYPASS), ADMIN_IDLE_SECRET,
// OPERATOR_TOKEN, CARREL_SITE_KEY, ANTHROPIC_API_KEY and Turnstile's two keys. Below are only Foxing's own.
type SiteSecrets = import("@dustinedwards/site-runtime/worker").SiteSecrets;

interface Env extends SiteSecrets {
  BETTER_AUTH_SECRET: string;
  // Google and Apple sign-in (site-runtime ./sign-in). Each button shows only when its
  // settings are all set. APPLE_CLIENT_ID is the Services ID; APPLE_PRIVATE_KEY the .p8 text.
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  APPLE_CLIENT_ID?: string;
  APPLE_TEAM_ID?: string;
  APPLE_KEY_ID?: string;
  APPLE_PRIVATE_KEY?: string;
  // Not yet set (Phase 4b gate): billing routes use the not-configured stub (503) until
  // all four are set as Worker secrets.
  STRIPE_SECRET_KEY?: string;
  // The video rooms' three (core video/client.ts). Unset until Dustin makes the RealtimeKit app: no room opens (503).
  REALTIMEKIT_ACCOUNT_ID?: string;
  REALTIMEKIT_APP_ID?: string;
  REALTIMEKIT_API_TOKEN?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  // The second Stripe endpoint's secret, for events about leaders' accounts; unset until leaders are paid.
  STRIPE_CONNECT_WEBHOOK_SECRET?: string;
  // The Authorization header RevenueCat sends with Plus bought on a phone; unset until the phone app sells Plus.
  REVENUECAT_WEBHOOK_SECRET?: string;
  STRIPE_PRICE_MONTHLY?: string;
  STRIPE_PRICE_ANNUAL?: string;
  // Printful's private token for the shop. Unset: the shop pages answer 404.
  PRINTFUL_TOKEN?: string;
  // Signs the unsubscribe links in notification emails; minted by the deploy. Unset: no notification email goes.
  EMAIL_LINK_SECRET?: string;
  // Operator bearer for /api/v1/admin/* (the admin MCP Worker). Unset: every bearer
  // request to the admin API is refused.
  ADMIN_OPERATOR_TOKEN?: string;
  // A Google Books API key; without it the cover lookup is keyless and Google's shared daily limit stops it.
  GOOGLE_BOOKS_API_KEY?: string;
}

// The React Router vite plugin supplies this virtual module at build time.
declare module "virtual:react-router/server-build";

declare module "virtual:islands" {
  export const SITE_SCRIPT: Readonly<{
    src: string;
    integrity?: string;
    crossOrigin?: "anonymous";
  }>;
}
