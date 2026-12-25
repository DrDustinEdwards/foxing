import { createExecutionContext, env } from "cloudflare:test";
import { forgetKeys } from "@dustinedwards/site-runtime/access-login";
import { RouterContextProvider } from "react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cloudflareContext } from "../app/context";
import { requireAdmin } from "../app/lib/admin.server";
import { seedUser, wipe } from "./test-api";

// The session is whoever x-test-user names; the admin list and Cloudflare Access are the real ones.
vi.mock("../app/lib/auth.server", () => ({
  sessionUserFromRequest: async (request: Request) => {
    const id = request.headers.get("x-test-user");
    return id && { id, email: `${id}@example.com` };
  },
}));

const TEAM = "https://foxing-test.cloudflareaccess.com";
const AUD = "test-access-audience";
const RS256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
const b64url = (data: string | ArrayBuffer) =>
  btoa(typeof data === "string" ? data : String.fromCharCode(...new Uint8Array(data)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

let team: CryptoKeyPair;
let stranger: CryptoKeyPair;

/** An Access token as Cloudflare signs one, here by `key`. */
async function tokenFor(email: string, claims: object = {}, key = team.privateKey) {
  const head = b64url(JSON.stringify({ alg: "RS256", kid: "team-key" }));
  const body = b64url(
    JSON.stringify({
      iss: TEAM,
      aud: [AUD],
      exp: Math.floor(Date.now() / 1000) + 60,
      email,
      ...claims,
    }),
  );
  const signature = await crypto.subtle.sign(
    RS256,
    key,
    new TextEncoder().encode(`${head}.${body}`),
  );
  return `${head}.${body}.${b64url(signature)}`;
}

const open = (
  run: (args: { context: RouterContextProvider; request: Request; params: object }) => unknown,
  user?: string,
  token?: string,
) => {
  const headers = new Headers();
  if (user) headers.set("x-test-user", user);
  if (token) headers.set("cf-access-jwt-assertion", token);
  const context = new RouterContextProvider();
  const gated = { ...env, ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };
  context.set(cloudflareContext, { env: gated, ctx: createExecutionContext() } as never);
  const request = new Request("https://foxing.test/admin", { headers });
  return Promise.resolve()
    .then(() => run({ context, request, params: { id: "reader" } }))
    .catch((thrown: unknown) => thrown);
};
const gate = (user?: string, token?: string) =>
  open(({ context, request }) => requireAdmin(context, request), user, token);

const refused = async (result: unknown) => {
  expect(result).toBeInstanceOf(Response);
  expect((result as Response).status).toBe(403);
  expect(await (result as Response).text()).toBe("Sign in through Cloudflare Access.");
};

beforeAll(async () => {
  const pair = () =>
    crypto.subtle.generateKey(
      { ...RS256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
      true,
      ["sign", "verify"],
    ) as Promise<CryptoKeyPair>;
  [team, stranger] = await Promise.all([pair(), pair()]);
});

beforeEach(async () => {
  await wipe();
  for (const id of ["admin", "admin2", "reader"]) await seedUser(id);
  forgetKeys();
  // Access's published keys: the team's one key.
  const jwk = await crypto.subtle.exportKey("jwk", team.publicKey);
  vi.stubGlobal("fetch", async (url: string) => {
    expect(url).toBe(`${TEAM}/cdn-cgi/access/certs`);
    return Response.json({ keys: [{ ...jwk, kid: "team-key" }] });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("the /admin pages' gate", () => {
  it("sends a visitor to sign in and a reader to /today, whatever Access token they carry", async () => {
    const visitor = (await gate()) as Response;
    expect(visitor.headers.get("Location")).toBe("/login?next=%2Fadmin");
    for (const token of [
      undefined,
      await tokenFor("reader@example.com"),
      await tokenFor("admin@example.com"),
    ]) {
      const reader = (await gate("reader", token)) as Response;
      expect(reader.status).toBe(302);
      expect(reader.headers.get("Location")).toBe("/today");
    }
  });

  it("lets an admin in only with Access's own token for their own email", async () => {
    const admin = await gate("admin", await tokenFor("admin@example.com"));
    expect(admin).toMatchObject({ user: { id: "admin" }, profile: { isAdmin: true } });
    // Access's email is compared without case.
    expect(await gate("admin2", await tokenFor("Admin2@Example.com"))).toMatchObject({
      user: { id: "admin2" },
    });

    await refused(await gate("admin"));
    await refused(await gate("admin", "not.a.token"));
    // Signed by a key Access does not publish.
    await refused(
      await gate("admin", await tokenFor("admin@example.com", {}, stranger.privateKey)),
    );
    // Another admin's Access session never stands in for this account.
    await refused(await gate("admin", await tokenFor("admin2@example.com")));
    await refused(
      await gate("admin", await tokenFor("admin@example.com", { aud: ["another-app"] })),
    );
    await refused(
      await gate(
        "admin",
        await tokenFor("admin@example.com", { iss: "https://evil.cloudflareaccess.com" }),
      ),
    );
    await refused(
      await gate(
        "admin",
        await tokenFor("admin@example.com", { exp: Math.floor(Date.now() / 1000) - 3600 }),
      ),
    );
  });

  it("refuses every admin when Access's keys cannot be fetched", async () => {
    vi.stubGlobal("fetch", async () => new Response("down", { status: 503 }));
    await refused(await gate("admin", await tokenFor("admin@example.com")));
  });

  // Every page under /admin, so one added without the gate fails here.
  const pages = import.meta.glob<{ loader?: (args: never) => unknown }>(
    "../app/routes/admin*.tsx",
    {
      eager: true,
    },
  );
  it.each(Object.entries(pages))(
    "%s turns a reader and a tokenless admin away",
    async (_file, page) => {
      const loader = page.loader as Parameters<typeof open>[0] | undefined;
      if (!loader) throw new Error("an /admin page with no loader has no gate");
      const reader = (await open(loader, "reader")) as Response;
      expect(reader.headers.get("Location")).toBe("/today");
      await refused(await open(loader, "admin"));
    },
  );

  it("covers the admin pages", () => {
    expect(Object.keys(pages).length).toBeGreaterThanOrEqual(11);
  });
});
