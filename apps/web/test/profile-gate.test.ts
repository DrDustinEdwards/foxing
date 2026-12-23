import { createExecutionContext, env } from "cloudflare:test";
import { RouterContextProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cloudflareContext } from "../app/context";
import { sessionUserFromRequest } from "../app/lib/auth.server";
import { requireProfile } from "../app/lib/profile.server";
import { seedAuthUser, seedUser, wipe } from "./test-api";

vi.mock("../app/lib/auth.server", () => ({
  sessionUserFromRequest: vi.fn(async (request: Request) => {
    const id = request.headers.get("x-test-user");
    return id && { id, email: `${id}@example.com` };
  }),
}));

const requestOf = (path: string, user?: string) =>
  new Request(`https://foxing.test${path}`, { headers: user ? { "x-test-user": user } : {} });
const open = (request: Request) => {
  const context = new RouterContextProvider();
  context.set(cloudflareContext, { env, ctx: createExecutionContext() } as never);
  return requireProfile(context, request);
};

// Every page for a signed-in reader goes through requireProfile: with no profile row yet, they go to /onboarding.
describe("profile gate", () => {
  beforeEach(async () => {
    await wipe();
    await seedAuthUser("reader");
  });

  it("sends a visitor to sign in, and a reader with no profile to onboarding, each to come back", async () => {
    for (const [user, at] of [
      [undefined, "/login"],
      ["reader", "/onboarding"],
    ] as const) {
      const res = await open(requestOf("/gifts/CODE?a=1", user)).catch((thrown: unknown) => thrown);
      expect(res).toBeInstanceOf(Response);
      expect((res as Response).headers.get("Location")).toBe(`${at}?next=%2Fgifts%2FCODE%3Fa%3D1`);
    }
  });

  it("gives the reader's profile, looking a request's reader up once", async () => {
    await seedUser("haver", "free", { username: "haver" });
    vi.mocked(sessionUserFromRequest).mockClear();
    const request = requestOf("/me", "haver");
    const [first] = await Promise.all([open(request), open(request)]);
    expect(first.profile.username).toBe("haver");
    expect(sessionUserFromRequest).toHaveBeenCalledOnce();
  });
});
