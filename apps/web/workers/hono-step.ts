import { IMMUTABLE_CACHE } from "@dustinedwards/site-runtime/image";
import { r2ObjectResponse } from "@dustinedwards/site-runtime/r2-object";
import { refuseCrossSite } from "@dustinedwards/site-runtime/origin";
import { accessAdmin } from "@dustinedwards/site-runtime/access";
import { authHandler } from "@dustinedwards/site-runtime/sign-in-form";
import type { GatewayStep } from "@dustinedwards/site-runtime/worker";
import { createApi } from "@foxing/api";
import { MONEY_OPEN, WRITERS_OPEN } from "@foxing/client/not-open";
import {
  billing,
  BOOK_INDEX_FILES,
  bookIndexCut,
  canOpenBookFile,
  createDb,
  isPrivateSlug,
  releasesDomain,
} from "@foxing/core";
import { Hono } from "hono";
import { anthropicCaller, anthropicStructured } from "../app/lib/anthropic.server";
import { edgeCache } from "../app/lib/cache.server";
import { images } from "../app/lib/images";
import {
  deleteUserAccount,
  getAuth,
  isFreshSession,
  sessionUserFromRequest,
} from "../app/lib/auth.server";
import { readerAssetContentType } from "../app/lib/reader-asset-type";
import { clubRoomHub } from "./club-room";

/** Whether a path is this prefix or an address under it: /books/x, not /booksy. */
export const under = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

const api = createApi({
  open: { money: MONEY_OPEN, writers: WRITERS_OPEN },
  resolveSession: (req, env: Env) => sessionUserFromRequest(req, env),
  isFresh: (req, env: Env) => isFreshSession(req, env),
  deleteUser: (req, env: Env, left) => deleteUserAccount(req, env, left),
  checkAdminAccess: async (req, env: Env, email) =>
    (await accessAdmin(req, env, { admins: [email] })) !== null,
  // Without ANTHROPIC_API_KEY only companion calls fail, cleanly.
  resolveStructuredCaller: (env: Env) => anthropicStructured(env),
  resolveCompanionCaller: (env: Env) => {
    const caller = anthropicCaller(env);
    if (caller) return caller;
    // oxlint-disable-next-line eslint/require-yield -- throws on first iteration by design, never yields
    return async function* missingKey() {
      throw new Error(
        "ANTHROPIC_API_KEY is not configured. Run: wrangler secret put ANTHROPIC_API_KEY",
      );
    };
  },
  // Without all four Stripe secrets the stub makes billing routes 503 and the pages offer no upgrade.
  resolveBilling: (env: Env) => {
    const stripe = billing.stripeSettings(env);
    if (!stripe)
      return { client: billing.notConfiguredBilling(), prices: { monthly: "", annual: "" } };
    return { client: billing.createStripeBilling(stripe), prices: stripe.prices };
  },
  resolveHub: (env: Env) => clubRoomHub(env.CLUB_ROOM),
  // Loaded when asked for: the Markdown renderer is large, and no other API answer needs it.
  drawJournalPost: async (env: Env, db, post) =>
    (await import("../app/lib/journal-body.server")).drawJournalPost(env, db, post),
});

const app = new Hono<{ Bindings: Env }>();

// Not-found answers (a missing reader asset or picture) are plainNotFound, a real 404.
const PASS = "x-foxing-pass";
app.notFound(() => new Response(null, { status: 404, headers: { [PASS]: "1" } }));
const plainNotFound = () => new Response("Not found", { status: 404 });

// Better Auth answers carry sessions and passkey challenges, so no browser or proxy keeps one.
app.on(["GET", "POST"], "/api/auth/*", async (c) => authHandler(await getAuth(c.env), c.req.raw));

// Every write is an /api/v1 route that skips React Router's Origin check, so a cross-origin browser write is refused
// here. An absent Origin passes (mobile app, admin MCP bearer calls, Stripe's webhook).
app.use("/api/v1/*", async (c, next) => refuseCrossSite(c.req.raw) ?? next());

app.route("/api/v1", api);

/** The API from inside the Worker, for the connector's tools (mcp-step.ts): the same checks as any caller of it. */
export const foxingApi = (request: Request, env: Env, ctx: ExecutionContext) =>
  app.fetch(request, env, ctx);

/** The edge keeps a book's files for a year: raise this when a fault in the files it already holds must go. */
const STORED_ASSETS = 2;

// Readium reader assets are served same-origin (no CORS for the HttpFetcher) from MEDIA under reader/<slug>/...;
// noindex keeps duplicate book text out of search.
app.get("/reader-assets/*", async (c) => {
  const url = new URL(c.req.url);
  let rest: string;
  try {
    rest = decodeURIComponent(url.pathname.replace(/^\/reader-assets\//, ""));
  } catch {
    return plainNotFound(); // a malformed escape
  }
  if (!rest || rest.includes("..")) return plainNotFound();

  // Only a classic's files are public. An upload's, a release's and any other slug with a prefix are private: the gate is asked on
  // every request and the answer is never stored for anyone else.
  const [slug] = rest.split("/");
  if (isPrivateSlug(slug)) {
    const user = await sessionUserFromRequest(c.req.raw, c.env);
    const db = createDb(c.env.DB);
    const viewerId = user?.id ?? null;
    const path = rest.slice(slug.length + 1);
    const cacheControl = "private, no-store";
    // A release stores no manifest or position list: both are made for each viewer, as long as the book they hold.
    const made = await releasesDomain.releaseIndexFile(db, c.env.MEDIA, viewerId, slug, path);
    if (made !== null)
      return new Response(made, {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": cacheControl,
          "X-Robots-Tag": "noindex",
        },
      });
    if (!(await canOpenBookFile(db, viewerId, slug, path))) {
      // The files that list a book's chapters go to a seat without the chapters still closed to it.
      const cut = BOOK_INDEX_FILES.has(path) ? await bookIndexCut(db, viewerId, slug) : null;
      const stored = cut && (await c.env.MEDIA.get(`reader/${rest}`));
      if (!stored) return plainNotFound();
      return Response.json(cut(await stored.json()), {
        headers: { "Cache-Control": cacheControl, "X-Robots-Tag": "noindex" },
      });
    }
    return r2ObjectResponse(c.req.raw, readerAssets(c.env.MEDIA, rest), `reader/${rest}`, {
      cacheControl,
      noindex: true,
    });
  }

  // A book's manifest can be written again (its contents list), so it is asked for afresh after five minutes and never stored here.
  if (rest === `${slug}/manifest.json`)
    return r2ObjectResponse(c.req.raw, readerAssets(c.env.MEDIA, rest), `reader/${rest}`, {
      cacheControl: "public, max-age=300",
      noindex: true,
    });

  const cache = edgeCache();
  const mediaRequest = new Request(`${url.origin}${url.pathname}?stored=${STORED_ASSETS}`);
  if (c.req.method === "GET") {
    const cached = await cache.match(mediaRequest);
    if (cached) return cached;
  }
  const res = await r2ObjectResponse(c.req.raw, readerAssets(c.env.MEDIA, rest), `reader/${rest}`, {
    cacheControl: IMMUTABLE_CACHE,
    noindex: true,
  });
  if (res.status === 200 && c.req.method === "GET")
    c.executionCtx.waitUntil(cache.put(mediaRequest, res.clone()));
  return res;
});

// A script, and any XML that is not a page of the book: application/xml, and the +xml types (an .ncx among them) a browser would also
// open as a document. Pages are application/xhtml+xml and pictures image/svg+xml, both cleaned when the book was stored.
const NEVER_RUN = /javascript|ecmascript|\/xml\b|^application\/(?!xhtml\+xml)[^;]*\+xml/i;

/**
 * The MEDIA bucket as the reader's files. A book's own scripts never run: Readium's frames are same-origin, so the
 * CSP ('self') would let an EPUB's external <script src> load, and a bare .xml page opened by its address runs what it holds; text/plain plus nosniff makes the browser refuse it.
 */
function readerAssets(bucket: R2Bucket, path: string) {
  const typed = <T extends R2Object | null>(object: T): T => {
    if (!object) return object;
    return new Proxy(object, {
      get(target, property) {
        if (property === "writeHttpMetadata")
          return (headers: Headers) => {
            target.writeHttpMetadata(headers);
            const stored = headers.get("Content-Type") ?? readerAssetContentType(path);
            headers.set(
              "Content-Type",
              NEVER_RUN.test(stored) ? "text/plain; charset=utf-8" : stored,
            );
          };
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  };
  return {
    head: async (key: string) => typed(await bucket.head(key)),
    get: async (key: string, options?: { range?: Headers }) =>
      typed(await bucket.get(key, options)),
  };
}

// Covers from COVERS under covers/ and the Journal's media from MEDIA under journal/ only, so no other key is served
// here. A size is a year-long immutable copy; a Journal address without its `v` (a replace keeps the key) an hour.
app.get("/media/*", (c) =>
  images.serve(c.req.raw, {
    read: (key) =>
      key.startsWith("covers/")
        ? c.env.COVERS.get(key.slice("covers/".length))
        : key.startsWith("journal/")
          ? c.env.MEDIA.get(key)
          : Promise.resolve(null),
    images: c.env.IMAGES,
    cache: edgeCache(),
    sizes: c.env.MEDIA,
    cacheControl: ({ key, url }) =>
      key.startsWith("covers/") || url.searchParams.has("v")
        ? IMMUTABLE_CACHE
        : "public, max-age=3600",
  }),
);

// Writes that can change a stored page beside Carrel's: the admin API (MCP included), and what a stored page shows of a reader,
// which is their name (beside a review, on their recap card), their address, their visibility and their account. Each accepted
// one purges every stored page. Saving anything else on a profile (the bio, the timezone, the genres) changes no stored page.
const READER_WRITES = ["/api/v1/me/username", "/api/v1/me/visibility", "/api/v1/account"];

export async function changesPages(request: Request, pathname: string): Promise<boolean> {
  if (under(pathname, "/api/v1/admin") || READER_WRITES.includes(pathname)) return true;
  if (pathname !== "/api/v1/me" || request.method !== "PATCH") return false;
  const patch: unknown = await request
    .clone()
    .json()
    .catch(() => null);
  return typeof patch === "object" && patch !== null && "displayName" in patch;
}

export const hono: GatewayStep<Env> = async (request, env, ctx, kit) => {
  const { pathname } = kit.url;
  // Asked before the API reads the body.
  const purges = await changesPages(request, pathname);
  const answer = await app.fetch(request, env, ctx);
  if (answer.headers.has(PASS)) return undefined;
  if (purges) kit.purgeAfterWrite(request, answer, `${request.method} ${pathname}`);
  return answer;
};
