export const SITE_ORIGIN = "https://foxing.app";
/** The Cloudflare Web Analytics site token for foxing.app: public, it is in every public page's beacon tag. */
export const WEB_ANALYTICS_TOKEN = "acd627d244b846928a587e4acaeffbe5";
// The beacon's settings, the ones Cloudflare's own injection wrote. `r: 1` sends each report to this site's own
// /cdn-cgi/rum: cloudflareinsights.com answers 404 for a zone whose beacon Cloudflare manages (measured 2026-12-06),
// so without it nothing is counted. Until site-runtime's cloudflareBeaconPinned writes them itself (its next release).
export const WEB_ANALYTICS_BEACON = JSON.stringify({
  version: "2024.11.0",
  token: WEB_ANALYTICS_TOKEN,
  r: 1,
  spa: 2,
});
export const PREVIEW_ORIGIN = "https://foxing.dustin-edwards.workers.dev";
export const COVER_ORIGIN = "https://covers.foxing.app";
export const OG_CACHE_ORIGIN = "https://og.foxing.app";
export const FONT_CACHE_ORIGIN = "https://fontcache.foxing.app";

export const HELLO_EMAIL = "hello@foxing.app";
export const PRIVACY_EMAIL = "privacy@foxing.app";
export const LEGAL_EMAIL = "legal@foxing.app";
export const SAFETY_EMAIL = "safety@foxing.app";
