import { schema } from "@foxing/core";
import { beforeEach, describe, expect, it } from "vitest";
import { deleteUserAccount, isFreshSession, sessionUserFromRequest } from "../app/lib/auth.server";
import { fakeStripe, orderOf, subscribe } from "./money";
import { ageSessions, signInHarness, userByEmail } from "./sign-in-harness";
import { callApi, db, fetchApi, json, testApi, wipe } from "./test-api";

// Downloading your data, connecting an app, and deleting your account need a sign-in from the last 10 minutes.
beforeEach(wipe);

const refusal = async (res: Response) => {
  expect(res.status).toBe(403);
  expect((await json<{ code: string }>(res)).code).toBe("SESSION_NOT_FRESH");
};

describe("an old sign-in, as the API sees it", () => {
  /** The money suites' API, with the caller's sign-in old or recent. */
  const apiOf = (f: ReturnType<typeof fakeStripe>, fresh: boolean) =>
    testApi({
      isFresh: async () => fresh,
      resolveBilling: () => ({ client: f.client, prices: { monthly: "m", annual: "a" } }),
    });

  it("is refused the export", async () => {
    const f = fakeStripe();
    await subscribe(f);
    await refusal(await callApi(apiOf(f, false), "/account/export", { user: "reader" }));

    const res = await callApi(apiOf(f, true), "/account/export", { user: "reader" });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain("foxing-export-reader.json");
  });

  it("is refused a key", async () => {
    const f = fakeStripe();
    await subscribe(f);
    const ask = { method: "POST", user: "reader", body: { app: "grok" } };
    await refusal(await callApi(apiOf(f, false), "/connections", ask));
    expect(await db().select().from(schema.connections)).toEqual([]);
    expect((await callApi(apiOf(f, true), "/connections", ask)).status).toBe(201);
  });

  it("is refused the deletion, and nothing is stopped at Stripe or erased", async () => {
    const f = fakeStripe();
    const orderId = await subscribe(f);
    const reader = { method: "DELETE", user: "reader", body: { successors: {} } };

    await refusal(await callApi(apiOf(f, false), "/account", reader));
    expect(f.asked.ended).toEqual([]);
    expect(f.asked.customersDeleted).toEqual([]);
    expect(await orderOf(orderId)).toMatchObject({ userId: "reader", status: "paid" });
    const ids = async () => (await db().select().from(schema.user)).map((u) => u.id).sort();
    expect(await ids()).toEqual(["leader", "reader"]);

    // The same call after a new sign-in ends the subscription and deletes the account.
    expect((await callApi(apiOf(f, true), "/account", reader)).status).toBe(204);
    expect(f.asked.ended).toContainEqual({ id: "sub_seat", when: "now" });
    expect(await ids()).toEqual(["leader"]);
  });
});

describe("a real session", () => {
  /** The API on Foxing's own auth: the session, its age and the deletion are all the Worker's. */
  async function signedIn(secret: string, email: string, deps: Parameters<typeof testApi>[0] = {}) {
    const h = await signInHarness(secret);
    const cookie = await h.signIn(email);
    const api = testApi({
      resolveSession: (req) => sessionUserFromRequest(req, h.testEnv),
      isFresh: (req) => isFreshSession(req, h.testEnv),
      deleteUser: (req, _e, left) => deleteUserAccount(req, h.testEnv, left),
      ...deps,
    });
    const call = (path: string, method = "GET") =>
      fetchApi(
        api,
        new Request(`https://foxing.app${path}`, {
          method,
          headers: { "content-type": "application/json", cookie },
          body: method === "GET" ? undefined : "{}",
        }),
      );
    return { ...h, cookie, call, user: await userByEmail(email) };
  }

  it("made 9 minutes ago may export; made 11 minutes ago may neither export nor delete", async () => {
    const email = "stale-reader@example.com";
    const { call, user, auth, cookie } = await signedIn("test-secret-value-for-fresh-only", email);

    await ageSessions(user.id, 9);
    expect((await call("/account/export")).status).toBe(200);

    await ageSessions(user.id, 11);
    await refusal(await call("/account/export"));
    await refusal(await call("/account", "DELETE"));
    expect(await userByEmail(email)).toBeDefined();
    // Still signed in: the refusal ended nothing.
    expect(await auth.api.getSession({ headers: new Headers({ cookie }) })).not.toBeNull();

    await ageSessions(user.id, 0);
    expect((await call("/account", "DELETE")).status).toBe(204);
    expect(await userByEmail(email)).toBeUndefined();
  });

  it("is deleted, sign-in rows and all, when storage fails after the data has gone", async () => {
    const email = "storage-down@example.com";
    const { call, testEnv, user } = await signedIn("test-secret-value-for-storage-down", email);
    // An upload of theirs, so there are files to remove, and both stores refuse.
    await db().insert(schema.books).values({
      id: "up-down",
      slug: "u_abcdefghijklmn",
      title: "Mine",
      author: "Me",
      language: "en",
      source: "upload",
      sourceType: "upload",
      addedBy: user.id,
    });
    const down = async () => {
      throw new Error("storage is down");
    };
    Object.assign(testEnv, { APP_KV: { delete: down }, MEDIA: { list: down, delete: down } });
    expect((await call("/account", "DELETE")).status).toBe(204);
    expect(await userByEmail(email)).toBeUndefined();
    expect(await db().select().from(schema.books)).toEqual([]);
  });

  it("is not fresh for a caller with no session at all", async () => {
    const { testEnv } = await signInHarness("test-secret-value-for-no-session");
    expect(await isFreshSession(new Request("https://foxing.app/account/export"), testEnv)).toBe(
      false,
    );
  });

  // The second lock: Better Auth's own deleteUser refuses an old session even if the API's check were skipped.
  it("is refused by the deletion itself when old, and Plus runs on", async () => {
    const email = "second-lock@example.com";
    const f = fakeStripe();
    const { call, user } = await signedIn("test-secret-value-for-second-lock", email, {
      isFresh: async () => true,
      resolveBilling: () => ({ client: f.client, prices: { monthly: "m", annual: "a" } }),
    });
    await db().insert(schema.profiles).values({
      id: user.id,
      username: "second",
      stripeCustomerId: "cus_1",
      subscriptionTier: "plus",
    });
    await ageSessions(user.id, 11);

    await refusal(await call("/account", "DELETE"));
    expect(await userByEmail(email)).toBeDefined();
    expect(f.asked.ended).toEqual([]);
    expect(f.asked.customersDeleted).toEqual([]);

    // Signed in again, the deletion goes through and Plus ends with it.
    await ageSessions(user.id, 0);
    expect((await call("/account", "DELETE")).status).toBe(204);
    expect(f.asked.ended).toEqual([{ id: "sub_plus", when: "now" }]);
    expect(f.asked.customersDeleted).toEqual(["cus_1"]);
  });
});
