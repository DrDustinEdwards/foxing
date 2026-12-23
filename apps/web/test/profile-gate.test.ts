import { createExecutionContext, env } from "cloudflare:test";
import { createDb, schema } from "@foxing/core";
import { RouterContextProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cloudflareContext } from "../app/context";
import { sessionUserFromRequest } from "../app/lib/auth.server";
import { requireProfile } from "../app/lib/profile.server";
import { seedAuthUser } from "./test-api";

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

describe("profile gate", () => {
  beforeEach(async () => {
    const db = createDb(env.DB);
    await db.delete(schema.profiles);
    await db.delete(schema.user);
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
    await createDb(env.DB).insert(schema.profiles).values({
      id: "reader",
      username: "haver",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    vi.mocked(sessionUserFromRequest).mockClear();
    const request = requestOf("/me", "reader");
    const [first] = await Promise.all([open(request), open(request)]);
    expect(first.profile.username).toBe("haver");
    expect(sessionUserFromRequest).toHaveBeenCalledOnce();
  });
});
