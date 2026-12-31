// Signing in to Foxing from another app (OAuth 2.1, @cloudflare/workers-oauth-provider): what the app may ask for, which apps may ask,
// and what a sign-in holds. It holds a connection's key (core domain/connections.ts), sealed by the library under the app's own token,
// so Settings, the export, account deletion, and the API's list of what a connection may do are the same as for a pasted key.
import {
  getOAuthApi,
  OAuthError,
  type OAuthProviderOptions,
} from "@cloudflare/workers-oauth-provider";
import { DCR_CALLBACKS } from "@dustinedwards/site-runtime/mcp-login";
import { mcpScopes } from "@dustinedwards/site-runtime/mcp-server";
import { connectionsDomain, createDb } from "@foxing/core";
import { SITE_ORIGIN } from "../origins";
import type { SIGNUP_SOURCES } from "../signup-source";

export const SCOPES = mcpScopes("foxing");
export const MCP_PATH = "/mcp";
export const MCP_URL = `${SITE_ORIGIN}${MCP_PATH}`;
const AUTHORIZE_PATH = "/oauth/authorize";
export const TOKEN_PATH = "/oauth/token";
export const REGISTER_PATH = "/oauth/register";

/** What a sign-in holds. */
export interface GrantProps {
  key: string;
}

const HALF_YEAR_S = 180 * 24 * 60 * 60;

// An app that publishes its own description (an https client id) needs no entry. One that registers itself may be sent back only to
// these, or to a program on the reader's own computer: a look-alike cannot have a reader's sign-in sent to it.
const CALLBACKS = new Set<string>([
  ...DCR_CALLBACKS,
  "https://claude.ai/api/mcp/auth_callback",
  "https://claude.com/api/mcp/auth_callback",
  "https://antigravity.google/oauth-callback",
  "https://vscode.dev/redirect",
  "cursor://anysphere.cursor-mcp/oauth/callback",
]);
const isLoopback = (uri: string) =>
  /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(uri);

/** Why an app may not register itself; null when it may. */
function registrationProblem(metadata: Record<string, unknown>): string | null {
  const asked = metadata.redirect_uris;
  if (!Array.isArray(asked) || asked.length === 0 || asked.length > 10)
    return "Name one to ten redirect URIs.";
  const other = asked.find(
    (uri) => typeof uri !== "string" || !(CALLBACKS.has(uri) || isLoopback(uri)),
  );
  return other === undefined
    ? null
    : `The redirect URI ${JSON.stringify(String(other).slice(0, 200))} is not one Foxing knows. Publish a Client ID Metadata Document, or write to hello@foxing.app.`;
}

/** The listing a new account is counted under when an app sent the reader to sign in: by the host it asks to be sent back to. */
export function sourceOfApp(redirectUri: string): keyof typeof SIGNUP_SOURCES {
  const { hostname, protocol } = new URL(redirectUri);
  const at = (host: string) => hostname === host || hostname.endsWith(`.${host}`);
  if (at("claude.ai") || at("claude.com")) return "claude";
  if (at("chatgpt.com") || at("openai.com")) return "chatgpt";
  if (at("grok.com") || at("x.ai")) return "grok";
  return at("cursor.com") || protocol === "cursor:" ? "cursor" : "ai-app";
}

type Handler = Extract<OAuthProviderOptions<Env>["apiHandler"], { fetch: unknown }>;

export const oauthOptions = (apiHandler: Handler): OAuthProviderOptions<Env> => ({
  apiRoute: MCP_PATH,
  apiHandler,
  defaultHandler: { fetch: () => new Response(null, { status: 404 }) },
  authorizeEndpoint: AUTHORIZE_PATH,
  tokenEndpoint: TOKEN_PATH,
  clientRegistrationEndpoint: REGISTER_PATH,
  scopesSupported: SCOPES.all,
  requiredScopes: [SCOPES.read],
  resourceMetadata: { resource: MCP_URL, resource_name: "Foxing" },
  clientIdMetadataDocumentEnabled: true,
  allowPrivateUseRedirectUris: true,
  // As long as the connection it holds, which ends after 180 days unused.
  refreshTokenTTL: HALF_YEAR_S,
  refreshTokenIdleTTL: HALF_YEAR_S,
  clientRegistrationCallback: ({ clientMetadata }) => {
    const why = registrationProblem(clientMetadata as Record<string, unknown>);
    return why ? { code: "invalid_redirect_uri", description: why } : undefined;
  },
  // Turned off in Settings, or gone with the account: the sign-in ends too, so the app asks the reader again.
  tokenExchangeCallback: async ({ props, env }) => {
    const { key } = props as GrantProps;
    if (!(await connectionsDomain.connectionOf(createDb(env.DB), key)))
      throw new OAuthError("invalid_grant", { description: "This connection was turned off." });
  },
});

/** The library's helpers for the page that asks the reader (routes/oauth-authorize.tsx). */
export const oauthApi = (env: Env) =>
  getOAuthApi(oauthOptions({ fetch: () => new Response(null, { status: 404 }) }), env);
