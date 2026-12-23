import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { requireProfileForUser } from "../app/lib/profile.server";
import { seedAuthUser, seedUser, wipe } from "./test-api";

// Every page for a signed-in reader goes through requireProfile: with no profile row yet, they go to /onboarding.
describe("profile gate", () => {
  beforeEach(wipe);

  it("redirects a signed-in user with no profile to /onboarding", async () => {
    await seedAuthUser("u_noprofile");
    let thrown: unknown;
    try {
      await requireProfileForUser(env as never, {
        id: "u_noprofile",
        email: "u_noprofile@example.com",
      });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(Response);
    const res = thrown as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/onboarding");
  });

  it("returns the profile when one exists (no redirect)", async () => {
    await seedUser("u_hasprofile", "free", { username: "haver" });
    const ctx = await requireProfileForUser(env as never, {
      id: "u_hasprofile",
      email: "u_hasprofile@example.com",
    });
    expect(ctx.profile.username).toBe("haver");
  });
});
