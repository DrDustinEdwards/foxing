// The connector's addresses: /mcp, the token and registration endpoints, and the documents that tell an app where to sign in. The page
// that asks the reader is a page like any other (app/routes/oauth-authorize.tsx).
import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { clientIp } from "@dustinedwards/site-runtime/http";
import { checkRateLimit, mcpOriginRefusal } from "@dustinedwards/site-runtime/mcp-server";
import type { GatewayStep } from "@dustinedwards/site-runtime/worker";
import {
  type GrantProps,
  MCP_PATH,
  oauthOptions,
  REGISTER_PATH,
  TOKEN_PATH,
} from "../app/lib/mcp/oauth.server";
import { foxingApi, under } from "./hono-step";

const DOCUMENTS = [
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-authorization-server",
];

const provider = new OAuthProvider<Env>(
  oauthOptions({
    // Loaded when asked for: no page needs the protocol.
    fetch: async (request, env, ctx) =>
      (await import("../app/lib/mcp/server.server")).serveConnector(
        request,
        env,
        (ctx as ExecutionContext & { props: GrantProps }).props,
        async (inner) => foxingApi(inner, env, ctx),
      ),
  }),
);

export const mcp: GatewayStep<Env> = async (request, env, ctx, kit) => {
  const { pathname } = kit.url;
  const mine =
    pathname === MCP_PATH ||
    pathname === TOKEN_PATH ||
    pathname === REGISTER_PATH ||
    DOCUMENTS.some((path) => under(pathname, path));
  if (!mine) return undefined;
  if (pathname === MCP_PATH) {
    const foreign = mcpOriginRefusal(request, ["https://claude.ai", "https://chatgpt.com"]);
    if (foreign) return foreign;
  }
  if (pathname === REGISTER_PATH && request.method === "POST") {
    const within = await checkRateLimit(env.RATE_LIMITER, `mcp-register:${clientIp(request)}`, 10);
    if (!within.allowed)
      return Response.json(
        { error: "temporarily_unavailable", error_description: "Too many registrations." },
        { status: 429, headers: { "Retry-After": String(within.retryAfter) } },
      );
  }
  return provider.fetch(request, env, ctx);
};
