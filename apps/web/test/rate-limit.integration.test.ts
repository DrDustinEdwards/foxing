import { env } from "cloudflare:test";
import { memoryLimiter } from "@dustinedwards/site-api/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fetchApi, json, seedUser, testApi, wipe } from "./test-api";

// The other suites run with a limiter that never says stop (test-api.ts fetchApi). Here the API counts on the real RateLimiter Durable Object.
const api = testApi();
const send = (
  [method, path]: readonly [string, string],
  who: { user?: string; ip?: string },
  limiter: unknown = env.RATE_LIMITER,
) => {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (who.user) headers["x-test-user"] = who.user;
  if (who.ip) headers["cf-connecting-ip"] = who.ip;
  return fetchApi(
    api,
    new Request(`https://test.local${path}`, {
      method,
      headers,
      body: method === "GET" ? undefined : "{}",
    }),
    limiter,
  );
};
/** How many of `n` calls sent together were let through to the route. One at a time, 240 of them passed the five second limit in CI. */
async function passed(
  route: readonly [string, string],
  who: Parameters<typeof send>[1],
  n: number,
) {
  const answers = await Promise.all(Array.from({ length: n }, () => send(route, who)));
  return answers.filter((answer) => answer.status !== 429).length;
}

// The limiter's windows are minutes of the clock, so a run of calls that crossed :00 would start a new count. The clock
// stands still at the middle of a minute for the whole suite.
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-01-01T00:00:30Z") });
  await wipe();
  for (const id of ["rl-ann", "rl-bob", "rl-cy"]) await seedUser(id);
});

afterAll(() => {
  vi.useRealTimers();
});

describe("the API's rate limit", () => {
  it.each([
    ["write", ["DELETE", "/library/no-such-book"], 60],
    ["read", ["GET", "/listings"], 60],
    ["sync", ["POST", "/sync"], 20],
    ["companion", ["POST", "/companion"], 20],
    ["suggest", ["GET", "/search/suggest"], 240],
  ] as const)(
    "lets a reader make %s calls up to the minute's limit, then answers 429",
    async (cls, route, limit) => {
      const user = `rl-${cls}`;
      await seedUser(user);
      expect(await passed(route, { user }, limit)).toBe(limit);
      const over = await send(route, { user });
      expect(over.status).toBe(429);
      expect((await json<{ code: string }>(over)).code).toBe("rate_limited");
    },
  );

  it("starts a new count when the minute turns", async () => {
    const sync = ["POST", "/sync"] as const;
    expect(await passed(sync, { user: "rl-cy" }, 21)).toBe(20);
    vi.setSystemTime(Date.now() + 60_000);
    expect((await send(sync, { user: "rl-cy" })).status).not.toBe(429);
    vi.setSystemTime(Date.now() - 60_000);
  });

  it("counts each reader apart, and each kind of call apart", async () => {
    const write = ["DELETE", "/library/no-such-book"] as const;
    expect(await passed(write, { user: "rl-ann" }, 61)).toBe(60);
    // Ann is stopped; Bob, from the same address, is not, and Ann's reads still go through.
    expect((await send(write, { user: "rl-ann", ip: "198.51.100.1" })).status).toBe(429);
    expect((await send(write, { user: "rl-bob", ip: "198.51.100.1" })).status).not.toBe(429);
    expect((await send(["GET", "/listings"], { user: "rl-ann" })).status).not.toBe(429);
  });

  it("counts a signed-out caller by address, before the route asks who they are", async () => {
    const write = ["POST", "/reports"] as const;
    expect((await send(write, { ip: "198.51.100.2" })).status).toBe(401);
    expect(await passed(write, { ip: "198.51.100.2" }, 60)).toBe(59);
    expect((await send(write, { ip: "198.51.100.2" })).status).toBe(429);
    expect((await send(write, { ip: "198.51.100.3" })).status).toBe(401);
  });

  it("when the counter fails, refuses the companion (it spends money) and lets other calls through", async () => {
    const broken = {
      idFromName: (name: string) => name,
      get: () => ({ hit: async () => Promise.reject(new Error("the counter is down")) }),
    };
    const companion = await send(["POST", "/companion"], { user: "rl-cy" }, broken);
    expect(companion.status).toBe(503);
    expect(companion.headers.get("content-type")).toContain("application/problem+json");
    expect(
      (await send(["DELETE", "/library/no-such-book"], { user: "rl-cy" }, broken)).status,
    ).not.toBe(503);
    expect((await send(["POST", "/sync"], { user: "rl-cy" }, broken)).status).not.toBe(503);
  });

  it("refuses every counted call when there is no counter at all, and still answers the rest", async () => {
    const write = await send(["DELETE", "/library/no-such-book"], { user: "rl-cy" }, null);
    expect(write.status).toBe(503);
    expect((await send(["POST", "/sync"], { user: "rl-cy" }, null)).status).toBe(503);
    expect((await send(["GET", "/me"], { user: "rl-cy" }, null)).status).toBe(200);
  });

  // One signed-out call to every route (the limit comes before the route asks who is calling), with a limiter that writes down what it was asked to count.
  it("counts every route that changes something, each in its own class", async () => {
    const counted = new Map<string, string>();
    const routes = new Set(
      api.routes.filter((r) => r.method !== "ALL").map((r) => `${r.method} ${r.path}`),
    );
    for (const route of routes) {
      const [method, path] = route.split(" ");
      const keys: string[] = [];
      const limiter = memoryLimiter((key) => keys.push(key) > 0);
      await send(
        [method, path.replaceAll(/:\w+(\{[^}]*\})?/g, "x")],
        { ip: "198.51.100.9" },
        limiter,
      );
      expect(keys.length, route).toBeLessThanOrEqual(1);
      if (keys[0]) expect(keys[0], route).toMatch(/^\w+:198\.51\.100\.9$/);
      counted.set(route, keys[0]?.split(":")[0] ?? "none");
    }
    const classOf = (cls: string) =>
      [...counted].flatMap(([route, c]) => (c === cls && !route.startsWith("GET ") ? [route] : []));
    // Stripe's and the store's webhooks are signed, and an unsubscribe link carries its own signature.
    expect(classOf("none").sort()).toEqual([
      "POST /email/unsubscribe",
      "POST /webhooks/revenuecat",
      "POST /webhooks/stripe",
    ]);
    expect(classOf("sync")).toEqual(["POST /sync"]);
    expect(classOf("companion")).toEqual(["POST /recommendations", "POST /companion"]);
    expect(classOf("write").length).toBeGreaterThan(150);
    // The reads that cost a whole file, a table, or the model.
    const reads = [...counted].flatMap(([route, c]) =>
      route.startsWith("GET ") && c !== "none" ? [`${route}: ${c}`] : [],
    );
    expect(reads.sort()).toEqual([
      "GET /account/export: read",
      "GET /admin/catalog-health: read",
      "GET /books/:id/file: read",
      "GET /dictionary/:word: suggest",
      "GET /listings: read",
      "GET /me/username-available: read",
      "GET /reads/:id/emails: read",
      "GET /recommendations: write",
      "GET /releases/:id/epub: read",
      "GET /releases/:id/text: read",
      "GET /search/elsewhere/cover/:id: suggest",
      "GET /search/elsewhere: read",
      "GET /search/suggest: suggest",
    ]);
  });
});
