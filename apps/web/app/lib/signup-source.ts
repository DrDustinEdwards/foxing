// Which listing sent a sign-up. A link there carries ?via=<source>: the first one a browser follows is kept in a cookie, and
// written on the account it makes (user.signup_source), as Foxhound does it.
import { privateRender } from "@dustinedwards/site-runtime/edge-cache";
import { hostCookie, readCookie } from "@dustinedwards/site-runtime/headers";

/** A new listing adds its line here before its links go out. */
const SIGNUP_SOURCES = {
  "grok-bot": "Grok bot",
  "firefox-store": "Firefox Add-ons",
  claude: "Claude connector",
  chatgpt: "ChatGPT connector",
  grok: "Grok connector",
  cursor: "Cursor connector",
  "ai-app": "Another AI app",
} as const;

type SignupSource = keyof typeof SIGNUP_SOURCES;

const VIA = "via";
export const VIA_COOKIE = `__Host-${VIA}`;
const VIA_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

const asSource = (value: string | null | undefined): SignupSource | null =>
  value && Object.hasOwn(SIGNUP_SOURCES, value) ? (value as SignupSource) : null;

const heldBy = (request: Request) => asSource(readCookie(request, VIA));
const namedIn = (url: URL | null) => asSource(url?.searchParams.get(VIA));

/** The source this browser arrived from: the one it holds, else the one this very address names, whose cookie is on its way. */
export const viaOf = (request: Request) => heldBy(request) ?? namedIn(new URL(request.url));

/** The response with the cookie set, when the address names a source and the browser holds none yet. */
export function rememberVia(request: Request, response: Response): Response {
  if (request.method !== "GET" || !request.url.includes(`${VIA}=`)) return response;
  const via = namedIn(new URL(request.url));
  if (!via || heldBy(request)) return response;
  const tagged = privateRender(response);
  tagged.headers.append("Set-Cookie", hostCookie(VIA, via, { maxAge: VIA_MAX_AGE_SECONDS }));
  tagged.headers.append("Cache-Control", "no-transform");
  return tagged;
}

/** `path` naming the source. The emailed link is often opened in another browser, which holds no cookie, so it carries this. */
export const withVia = (path: string, via: string | null) =>
  via ? `${path}&${new URLSearchParams({ [VIA]: via })}` : path;

/** The app whose connection brought this person to sign in (routes/oauth-authorize.tsx), by the host it asks to be sent back to. */
export function sourceOfApp(redirectUri: string): SignupSource {
  const { hostname, protocol } = new URL(redirectUri);
  const at = (host: string) => hostname === host || hostname.endsWith(`.${host}`);
  if (at("claude.ai") || at("claude.com")) return "claude";
  if (at("chatgpt.com") || at("openai.com")) return "chatgpt";
  if (at("grok.com") || at("x.ai")) return "grok";
  return at("cursor.com") || protocol === "cursor:" ? "cursor" : "ai-app";
}

/** The source of the account this request makes: this browser's, else the one its emailed link carries. */
export function sourceAtSignup(request: Request): SignupSource | null {
  const { origin, searchParams } = new URL(request.url);
  const welcome = searchParams.get("newUserCallbackURL");
  return heldBy(request) ?? (welcome ? namedIn(URL.parse(welcome, origin)) : null);
}

/** A stored source as the admin pages say it. */
export function sourceWords(stored: string | null) {
  const source = asSource(stored);
  return source ? SIGNUP_SOURCES[source] : (stored ?? "No listing");
}
