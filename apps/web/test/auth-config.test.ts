import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { getAuth } from "../app/lib/auth.server";

// Google OAuth cannot be exercised end to end without a real Google handshake, so this
// verifies the wiring: the callback route the Google console points at
// (/api/auth/callback/google) is served by the auth handler rather than falling through
// to a 404.
describe("auth config", () => {
  it("serves the Google callback route (not a 404 fall-through)", async () => {
    const auth = await getAuth(env as unknown as Env);
    // No oauth state/code: the handler must recognize the route and redirect to its
    // error screen. A 404 would mean the provider was never registered.
    const res = await auth.handler(
      new Request("https://foxing.test/api/auth/callback/google", { redirect: "manual" }),
    );
    expect(res.status).not.toBe(404);
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
  });

  it("trusts the site and the app, and no workers.dev address", async () => {
    const auth = await getAuth(env as unknown as Env);
    expect(auth.options.trustedOrigins).toEqual(["https://foxing.app", "foxing://"]);
  });
});
