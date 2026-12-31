// Which listing sent a sign-up. A link there carries ?via=<source>: the first one a browser follows is kept in a cookie, and
// written on the account it makes (user.signup_source), as Foxhound does it.
import { signupVia } from "@dustinedwards/site-runtime/signup-source";

/** A new listing adds its line here before its links go out. */
const SIGNUP_SOURCES = { "grok-bot": "Grok bot", "firefox-store": "Firefox Add-ons" } as const;

type SignupSource = keyof typeof SIGNUP_SOURCES;

const VIA = "via";
export const VIA_COOKIE = `__Host-${VIA}`;

/** The ?via= cookie: the worker's `remember` sets it on the first listing link a browser follows. */
export const listingVia = signupVia(SIGNUP_SOURCES, VIA);

/** The source this browser arrived from: the one it holds, else the one this very address names, whose cookie is on its way. */
export const viaOf = (request: Request) =>
  listingVia.held(request) ?? listingVia.named(new URL(request.url));

/** `path` naming the source. The emailed link is often opened in another browser, which holds no cookie, so it carries this. */
export const withVia = (path: string, via: string | null) =>
  via ? `${path}&${new URLSearchParams({ [VIA]: via })}` : path;

/** The source of the account this request makes: this browser's, else the one its emailed link carries. */
export function sourceAtSignup(request: Request): SignupSource | null {
  const { origin, searchParams } = new URL(request.url);
  const welcome = searchParams.get("newUserCallbackURL");
  return (
    listingVia.held(request) ?? (welcome ? listingVia.named(URL.parse(welcome, origin)) : null)
  );
}

/** A stored source as the admin pages say it. */
export function sourceWords(stored: string | null) {
  return listingVia.isSource(stored) ? SIGNUP_SOURCES[stored] : (stored ?? "No listing");
}
