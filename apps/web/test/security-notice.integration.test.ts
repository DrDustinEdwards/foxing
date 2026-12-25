import { schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { deleteUserAccount, sessionUserFromRequest } from "../app/lib/auth.server";
import { signInHarness } from "./sign-in-harness";
import { testApi, db } from "./test-api";

describe("signing out the other devices", () => {
  it("ends them and mails a security notice", async () => {
    const { sent, auth, post, signIn } = await signInHarness("test-secret-value-for-notice-only");

    const email = "notice-reader@example.com";
    const here = await signIn(email);
    await signIn(email);

    const headers = new Headers({ cookie: here });
    expect(await auth.api.listSessions({ headers })).toHaveLength(2);
    expect((await post("/revoke-other-sessions", {}, here)).status).toBe(200);
    expect(await auth.api.listSessions({ headers })).toHaveLength(1);

    await vi.waitFor(() => expect(sent.at(-1)?.subject).toMatch(/^Foxing: /));
    expect(sent.at(-1)?.to).toBe(email);
    expect(sent.at(-1)?.text).toContain("https://foxing.app/settings");
  });
});

// Better Auth's own email-change link acts on a GET, so a mail scanner could approve the change;
// the mail must carry the /email/confirm page, whose POST is the only thing that acts.
describe("changing the email", () => {
  it("mails the confirm page, never Better Auth's GET link", async () => {
    const { sent, post, signIn } = await signInHarness("test-secret-value-for-email-change");
    const email = "moving-reader@example.com";
    const cookie = await signIn(email);

    const res = await post("/change-email", { newEmail: "moved-reader@example.com" }, cookie);
    expect(res.status).toBe(200);
    expect(sent.at(-1)?.to).toBe(email);
    expect(sent.at(-1)?.text).toMatch(/https:\/\/foxing\.app\/email\/confirm\?token=[\w.-]+/);
    expect(sent.at(-1)?.text).not.toContain("verify-email");
  });
});

describe("deleting the account", () => {
  it("removes the user and their sessions through Better Auth and mails a notice", async () => {
    const { sent, testEnv, auth, signIn } = await signInHarness(
      "test-secret-value-for-delete-only",
    );
    const email = "leaving-reader@example.com";
    const cookie = await signIn(email);

    const api = testApi({
      resolveSession: (req) => sessionUserFromRequest(req, testEnv),
      deleteUser: (req, _e, left) => deleteUserAccount(req, testEnv, left),
    });
    const res = await api.fetch(
      new Request("https://foxing.app/account", {
        method: "DELETE",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ successors: {} }),
      }),
      testEnv as never,
    );
    expect(res.status).toBe(204);
    expect(await db().select().from(schema.user).where(eq(schema.user.email, email))).toHaveLength(
      0,
    );
    expect(await auth.api.getSession({ headers: new Headers({ cookie }) })).toBeNull();
    await vi.waitFor(() => expect(sent.at(-1)?.text).toContain("were deleted"));
    expect(sent.at(-1)?.to).toBe(email);
  });
});

// Better Auth answers a call that carries a request with a Response unless asked not to, which
// sent every signed-in reader back to /login.
describe("a signed-in GET", () => {
  it("finds the reader's session", async () => {
    const { testEnv, signIn } = await signInHarness("test-secret-value-for-get-session");
    const email = "returning-reader@example.com";
    const cookie = await signIn(email);

    const page = new Request("https://foxing.app/me", { headers: { cookie } });
    expect(await sessionUserFromRequest(page, testEnv)).toMatchObject({ email });
  });
});
