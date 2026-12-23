import { env } from "cloudflare:test";
import { createDb, schema } from "@foxing/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sessionUserFromRequest } from "../app/lib/auth.server";
import { requireProfile } from "../app/lib/profile.server";
import { seedAuthUser } from "./test-api";

// Regression: a signed-in user with NO profile row (account predates onboarding, or
// signed up but never chose a username) must be redirected to /onboarding. The /me
// loader used to fetch its own API and crash on the response, throwing a raw 500.
// Every profile-gated loader (/me, /library) now routes through requireProfile.

vi.mock("../app/lib/auth.server", () => ({ sessionUserFromRequest: vi.fn() }));
const signedIn = (id: string) => {
  vi.mocked(sessionUserFromRequest).mockResolvedValue({ id, email: `${id}@example.com` });
  return new Request("https://foxing.test/me");
};

describe("profile gate", () => {
  beforeEach(async () => {
    const db = createDb(env.DB);
    await db.delete(schema.profiles);
    await db.delete(schema.user);
  });

  it("redirects a signed-in user with no profile to /onboarding", async () => {
    await seedAuthUser("u_noprofile");
    let thrown: unknown;
    try {
      await requireProfile(env as never, signedIn("u_noprofile"));
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(Response);
    const res = thrown as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/onboarding");
  });

  it("returns the profile when one exists, looking a request's reader up once", async () => {
    await seedAuthUser("u_hasprofile");
    await createDb(env.DB).insert(schema.profiles).values({
      id: "u_hasprofile",
      username: "haver",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const request = signedIn("u_hasprofile");
    const ctx = await requireProfile(env as never, request);
    expect(ctx.profile.username).toBe("haver");
    vi.mocked(sessionUserFromRequest).mockClear();
    await Promise.all([
      requireProfile(env as never, request),
      requireProfile(env as never, request),
    ]);
    expect(sessionUserFromRequest).not.toHaveBeenCalled();
  });
});
