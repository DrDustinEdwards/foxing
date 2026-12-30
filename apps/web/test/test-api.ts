import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { memoryLimiter } from "@dustinedwards/site-api/testing";
import { adminEmails } from "@dustinedwards/site-runtime/access";
import { type ApiDeps, createApi } from "@foxing/api";
import {
  addUpload,
  billing,
  createDb,
  deleteAccount,
  schema,
  seatBilling,
  unpackUpload,
} from "@foxing/core";
import { and, eq, getTableName, is } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import { drawJournalPost } from "../app/lib/journal-body.server";

export const db = () => createDb(env.DB);
export const DAY = 86_400_000;

export const json = async <T = Record<string, never>>(res: Response | Promise<Response>) =>
  (await (await res).json()) as T;

const TABLES = Object.values(schema).flatMap((t) => (is(t, SQLiteTable) ? [getTableName(t)] : []));

/** Empties every table the schema names. Foreign keys are checked once all the deletes are done, so their order does not matter. */
export async function wipe() {
  await env.DB.batch([
    env.DB.prepare("PRAGMA defer_foreign_keys = on"),
    ...TABLES.map((name) => env.DB.prepare(`DELETE FROM "${name}"`)),
  ]);
}

// The API as the integration suites build it: the caller is whoever the x-test-user header
// names, and the companion and billing are stubs that fail if a suite reaches them. A suite
// passes only the dependencies it tests.
export function testApi(deps: Partial<ApiDeps> = {}) {
  return createApi({
    // The suites prove the features themselves, open to readers or not; money-closed.integration.test.ts tries them closed.
    open: { money: true, writers: true },
    resolveSession: async (req) => {
      const id = req.headers.get("x-test-user");
      return id ? { id, email: `${id}@example.com` } : null;
    },
    resolveCompanionCaller: () =>
      // oxlint-disable-next-line eslint/require-yield -- throws on first iteration by design, never yields
      async function* unused() {
        throw new Error("not used in this suite");
      },
    // Every test caller signed in just now; account-fresh.integration.test.ts runs the real check.
    isFresh: async () => true,
    // The real one is Better Auth's deleteUser (security-notice.integration.test.ts).
    deleteUser: async (_req, e, { userId, successors, billing }) => {
      await deleteAccount(createDb(e.DB), userId, successors, billing, adminEmails(e));
      return "deleted";
    },
    resolveBilling: () => ({
      client: billing.notConfiguredBilling(),
      prices: { monthly: "", annual: "" },
    }),
    drawJournalPost: (e, d, post) => drawJournalPost(e as unknown as Env, d, post),
    ...deps,
  });
}

export type Req = { method?: string; user?: string; body?: unknown };

/** One request to the API, answered once the work it left for after its answer is done. Never over the rate limit unless a suite brings a `limiter` (rate-limit.integration.test.ts): a suite is one busy minute. */
export async function fetchApi(
  api: ReturnType<typeof testApi>,
  request: Request,
  limiter: unknown = memoryLimiter(),
) {
  const ctx = createExecutionContext();
  const res = await api.fetch(request, { ...env, RATE_LIMITER: limiter } as never, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

/** One JSON request to the API, as `user` or signed out. */
export function callApi(
  api: ReturnType<typeof testApi>,
  path: string,
  { method = "GET", user, body }: Req = {},
) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (user) headers["x-test-user"] = user;
  return fetchApi(
    api,
    new Request(`https://test.local${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  );
}

export async function seedAuthUser(id: string) {
  await db()
    .insert(schema.user)
    .values({
      id,
      name: id,
      email: `${id}@example.com`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
}

/** A user and their profile: the two rows a signed-in caller needs. */
export async function seedUser(
  id: string,
  tier: "free" | "plus" = "free",
  profile: Partial<typeof schema.profiles.$inferInsert> = {},
) {
  await seedAuthUser(id);
  await db()
    .insert(schema.profiles)
    .values({
      id,
      username: id,
      subscriptionTier: tier,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...profile,
    });
}

export async function seatOf(clubId: string, userId: string) {
  const [seat] = await db()
    .select()
    .from(schema.clubMembers)
    .where(and(eq(schema.clubMembers.clubId, clubId), eq(schema.clubMembers.userId, userId)));
  return seat;
}

/** The payment moves of a suite in which nobody has paid anything: Stripe is never reached. */
export const noMoney = () =>
  seatBilling({ db: db(), client: billing.notConfiguredBilling() }, () => false);

/** A readable catalog book: `book-<id>`, or the fields a test sets. */
export async function seedBook(id: string, values: Partial<typeof schema.books.$inferInsert> = {}) {
  await db()
    .insert(schema.books)
    .values({
      id,
      title: `Book ${id}`,
      author: "Author",
      slug: `book-${id}`,
      source: "gutenberg",
      sourceType: "catalog",
      language: "en",
      ...values,
    });
}

/** The cookies a response set, as the Cookie header the next request sends back. */
export const cookiesFrom = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

/** A reader's own book, uploaded and unpacked as the background job would. */
export async function uploadBook(userId: string, bytes: ArrayBuffer | Uint8Array<ArrayBuffer>) {
  const file = { size: bytes.byteLength, body: new Blob([bytes]).stream() };
  const book = await addUpload(db(), env.MEDIA, userId, file);
  await unpackUpload(db(), env.MEDIA, book.bookId);
  return book;
}
