// Which listing sent a sign-up, as the pages need it: the sources, the cookie's name, and their words. A link there
// carries ?via=<source>; reading and keeping it is the server's (signup-source.server.ts).

/** A new listing adds its line here before its links go out. */
export const SIGNUP_SOURCES = {
  "grok-bot": "Grok bot",
  "firefox-store": "Firefox Add-ons",
  claude: "Claude connector",
  chatgpt: "ChatGPT connector",
  grok: "Grok connector",
  cursor: "Cursor connector",
  "ai-app": "Another AI app",
} as const;

export const VIA = "via";
export const VIA_COOKIE = `__Host-${VIA}`;

/** `path` naming the source. The emailed link is often opened in another browser, which holds no cookie, so it carries this. */
export const withVia = (path: string, via: string | null) =>
  via ? `${path}&${new URLSearchParams({ [VIA]: via })}` : path;

const isListed = (value: string): value is keyof typeof SIGNUP_SOURCES =>
  Object.hasOwn(SIGNUP_SOURCES, value);

/** A stored source as the admin pages say it. */
export const sourceWords = (stored: string | null) =>
  stored && isListed(stored) ? SIGNUP_SOURCES[stored] : (stored ?? "No listing");
