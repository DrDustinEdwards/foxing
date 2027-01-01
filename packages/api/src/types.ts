import type { limit } from "@dustinedwards/site-runtime/rate-limit";
import type {
  BillingClient,
  BillingPriceConfig,
  ClubSuccessors,
  SeatBilling,
  CompanionCaller,
  Db,
  catalogRepo,
  RoomClient,
  RoomEnv,
  SignedInProfile,
  StructuredCaller,
} from "@foxing/core";
import type { JournalPost, ReadLiveMessage } from "@foxing/types";

// The live-layer seam. `broadcast` runs AFTER the D1 write commits; `connect` upgrades a membership-checked request to the club's
// ClubRoom socket. The DO is fan-out only and never writes D1; before each send it closes the socket of anyone whose seat has ended.
export type ClubLiveHub = {
  broadcast: (clubId: string, message: ReadLiveMessage) => Promise<void>;
  connect: (clubId: string, userId: string, request: Request) => Promise<Response>;
};

// RoomEnv: the three REALTIMEKIT_ secrets of the video rooms (core video/client.ts). Any one unset: no room opens.
type Bindings = RoomEnv & {
  DB: D1Database;
  APP_KV: KVNamespace;
  // The foxing-epubs bucket: a reader's uploaded EPUB is stored and unpacked in it under reader/ (routes/uploads.ts).
  MEDIA?: R2Bucket;
  // Where a community book's cover is kept (core domain/covers.ts).
  COVERS?: R2Bucket;
  // The companion queue; the route hands it the chapter digests one request should not wait for (routes/companion.ts).
  COMPANION_CACHE_QUEUE?: Queue<{ bookId: string; chapterId: string }>;
  // site-runtime's RateLimiter Durable Object (middleware/rate-limit.ts).
  RATE_LIMITER?: Parameters<typeof limit>[0];
  // Operator bearer for /admin/* (the admin MCP Worker). A Worker secret; when unset,
  // every bearer request to /admin/* is refused (operator.ts).
  ADMIN_OPERATOR_TOKEN?: string;
  // Better Auth's secret; the admin confirmation key is derived from it (admin-confirm.ts).
  BETTER_AUTH_SECRET?: string;
  // Signs the unsubscribe links in notification emails (core push/unsubscribe.ts). Minted by the deploy; unset: no email copies go.
  EMAIL_LINK_SECRET?: string;
  // Who is an admin (site-runtime isAdminEmail): the main admin and the comma-separated co-owners.
  // ADMIN_EMAIL unset: nobody.
  ADMIN_EMAIL?: string;
  CO_OWNER_EMAILS?: string;
  // The Authorization header RevenueCat sends with a phone store's purchase events. Unset: those events are refused.
  REVENUECAT_WEBHOOK_SECRET?: string;
  // The shop (core shop/): Printful's private token and Stripe's secrets. Without all three the shop is closed.
  PRINTFUL_TOKEN?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  // Affiliate ids appended to buy links (core config/affiliate.ts); vars, both optional.
  AMAZON_ASSOC_TAG?: string;
  BOOKSHOP_AFFILIATE_ID?: string;
};

export type SessionUser = { id: string; email: string };

type Variables = {
  requestId: string;
  db: Db;
  session: SessionUser | null;
  viaOperator: boolean;
  /** Set when the caller is an app the reader connected (middleware/connection.ts). */
  connectionId?: string;
  profile: SignedInProfile | null;
  streamCompanion: CompanionCaller;
  structuredCompanion: StructuredCaller | null;
  billing: { client: BillingClient; prices: BillingPriceConfig };
  rooms: RoomClient | null;
  hub: ClubLiveHub;
  deleteUser: ApiDeps["deleteUser"];
  isFresh: ApiDeps["isFresh"];
  open: ApiDeps["open"];
  drawJournalPost: ApiDeps["drawJournalPost"];
};

export type Env = { Bindings: Bindings; Variables: Variables };

// The Worker injects session resolution, keeping this package free of an auth-provider dependency. Like resolveCompanionCaller it is a
// per-request function, since secrets are only reachable per request; tests inject stubs.
export type ApiDeps = {
  // What is open to readers, from the one list the pages ask (packages/client/src/not-open.ts). See requireOpen in ./http.
  open: Record<"money" | "writers", boolean>;
  resolveSession(req: Request, env: Bindings): Promise<SessionUser | null>;
  resolveCompanionCaller(env: Bindings): CompanionCaller;
  resolveStructuredCaller?(env: Bindings): StructuredCaller | null;
  // Per-request like the above; unset secrets yield a stub whose methods throw a 503.
  resolveBilling(env: Bindings): { client: BillingClient; prices: BillingPriceConfig };
  // The video service's client; absent, it is built from the REALTIMEKIT_ secrets (null when one is missing). Tests give a stand-in.
  resolveRooms?(env: Bindings): RoomClient | null;
  // A Journal post's Markdown and cover as the website draws them; the renderer and its stored renders are the Worker's.
  drawJournalPost(
    env: Bindings,
    db: Db,
    post: catalogRepo.JournalPost,
  ): Promise<Pick<JournalPost, "html" | "cover">>;
  // Optional: a no-op hub is supplied when absent, so non-club callers run without a Durable Object binding.
  resolveHub?(env: Bindings): ClubLiveHub;
  // Whether Cloudflare Access let this request through for `email` (the signed-in
  // admin), checked on /admin/* (middleware/admin-access.ts). The Worker
  // verifies Access's signed token (site-runtime ./access accessAdmin). Absent: refused.
  checkAdminAccess?(req: Request, env: Bindings, email: string): Promise<boolean>;
  // Whether the reader signed in within the last 10 minutes (site-runtime requireFreshSession),
  // for the account export and, before anything else is done, the deletion; Better Auth's deleteUser checks again.
  isFresh(req: Request, env: Bindings): Promise<boolean>;
  // The reader's own deletion (DELETE /account): the Worker runs Better Auth's deleteUser, which
  // needs a sign-in from the last 10 minutes and runs core eraseAccountData with `successors`
  // first. "not_fresh": refused, nothing deleted.
  deleteUser(
    req: Request,
    env: Bindings,
    input: { userId: string; successors: ClubSuccessors; billing: SeatBilling },
  ): Promise<"deleted" | "not_fresh">;
};
