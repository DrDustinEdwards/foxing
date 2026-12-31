import { createExecutionContext } from "cloudflare:test";
import { schema } from "@foxing/core";
import { RouterContextProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cloudflareContext } from "../app/context";
import { afterLinkNew } from "../app/lib/auth-client";
import { VIA_COOKIE } from "../app/lib/signup-source";
import { listingVia, viaOf } from "../app/lib/signup-source.server";
import * as emailConfirm from "../app/routes/email-confirm";
import * as settings from "../app/routes/settings";
import * as signInConfirm from "../app/routes/sign-in-confirm";
import { ageSessions, signInHarness, userByEmail } from "./sign-in-harness";
import { db, wipe } from "./test-api";

// The pages an emailed link opens, and Settings' own post: what a GET must not do, and what only the button's POST does.
type Harness = Awaited<ReturnType<typeof signInHarness>>;
type Page = { loader: (args: never) => unknown; action: (args: never) => unknown };

/** One of a page's two functions, run on the harness's auth; a thrown redirect is its answer. */
function run(h: Harness, fn: (args: never) => unknown, request: Request) {
  const context = new RouterContextProvider();
  context.set(cloudflareContext, { env: h.testEnv, ctx: createExecutionContext() } as never);
  return Promise.resolve()
    .then(() => fn({ context, request, params: {} } as never))
    .catch((thrown: unknown) => thrown);
}
const opened = (h: Harness, page: Page, url: string, cookie = "") =>
  run(h, page.loader, new Request(url, { headers: { cookie, "cf-connecting-ip": h.ip } }));
/** The page's button: its form posted back to the page's own address. */
const pressed = (h: Harness, page: Page, url: string, form: Record<string, string>, cookie = "") =>
  run(
    h,
    page.action,
    new Request(url, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: "https://foxing.app",
        "cf-connecting-ip": h.ip,
        cookie,
      },
      body: new URLSearchParams(form),
    }),
  ) as Promise<Response>;

const linkIn = (mail: { text: string } | undefined, path: string) => {
  const url = mail?.text.match(new RegExp(`https://foxing\\.app${path}\\?\\S+`))?.[0];
  if (!url) throw new Error(`no ${path} link in the mail`);
  return url;
};
const sessionCookie = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .find((c) => c.includes("session_token")) ?? "";
const sessionsOf = async (h: Harness, cookie: string) =>
  h.auth.api.listSessions({ headers: new Headers({ cookie }) });

beforeEach(wipe);
afterEach(() => vi.unstubAllGlobals());

it("a ?via= link is remembered once, for a source we list, on a page no cache keeps", () => {
  const visit = (path: string, cookie = "") =>
    listingVia.remember(
      new Request(`https://foxing.app${path}`, { headers: { cookie } }),
      new Response("page", { headers: { "Cache-Control": "public", "Cache-Tag": "books" } }),
    ).headers;
  const tagged = visit("/read/emma-austen?chapter=x&via=grok-bot");
  expect(tagged.get("Set-Cookie")).toContain(`${VIA_COOKIE}=grok-bot`);
  expect(tagged.get("Set-Cookie")).toContain("Max-Age=2592000");
  expect(tagged.get("Cache-Control")).toContain("no-transform");
  expect(tagged.get("Cache-Control")).toContain("no-store");
  expect(tagged.get("Cache-Tag")).toBeNull();
  for (const path of ["/", "/?via=nobody", "/?via=constructor"])
    expect(visit(path).get("Set-Cookie")).toBeNull();
  expect(visit("/?via=grok-bot", `${VIA_COOKIE}=grok-bot`).get("Set-Cookie")).toBeNull();
  // The bot links to /signup itself, whose form is drawn before the browser holds the cookie.
  expect(viaOf(new Request("https://foxing.app/signup?via=grok-bot"))).toBe("grok-bot");
});

describe("the emailed sign-in link", () => {
  /** Auth with the bot check on, as it is live, and Turnstile's answer set by the test. */
  async function withBotCheck(secret: string) {
    const h = await signInHarness(secret, {
      TURNSTILE_SITE_KEY: "test-site-key",
      TURNSTILE_SECRET_KEY: "test-turnstile-secret",
    } as Partial<Env>);
    vi.stubGlobal("fetch", async (url: string | URL, init: RequestInit) => {
      expect(String(url)).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
      const { response } = JSON.parse(String(init.body)) as { response: string };
      return Response.json({ success: response === "human", hostname: "foxing.app" });
    });
    const ask = (email: string, captcha?: string, newUserCallbackURL?: string) =>
      h.post(
        "/sign-in/magic-link",
        { email, callbackURL: "/me", newUserCallbackURL },
        "",
        captcha ? { "x-captcha-response": captcha } : {},
      );
    return { ...h, ask };
  }

  it("is mailed only to a request that passed the bot check", async () => {
    const { ask, sent } = await withBotCheck("test-secret-value-for-bot-check");
    expect((await ask("bot@example.com")).status).toBe(400);
    expect((await ask("bot@example.com", "robot")).status).toBe(403);
    expect(sent).toEqual([]);
    expect(await userByEmail("bot@example.com")).toBeUndefined();
    expect((await ask("bot@example.com", "human")).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it("signs nobody in when opened, and signs in once when its button is pressed", async () => {
    const h = await withBotCheck("test-secret-value-for-link-pages");
    const email = "link-reader@example.com";
    expect((await h.ask(email, "human")).status).toBe(200);
    const url = linkIn(h.sent.at(-1), "/sign-in/confirm");
    expect(new URL(url).searchParams.get("callbackURL")).toBe("/me");

    // What a mail scanner does: opening the link shows the button and spends nothing.
    expect(await opened(h, signInConfirm, url)).toEqual({ problem: null });
    expect(await opened(h, signInConfirm, url)).toEqual({ problem: null });
    expect(await userByEmail(email)).toBeUndefined();
    expect(await db().select().from(schema.session)).toEqual([]);

    const form = Object.fromEntries(new URL(url).searchParams);
    const page = url.split("?")[0];
    const done = await pressed(h, signInConfirm, page, form);
    expect(done.status).toBe(302);
    expect(done.headers.get("Location")).toBe("https://foxing.app/me");
    const cookie = sessionCookie(done);
    expect(await sessionsOf(h, cookie)).toHaveLength(1);
    expect(await userByEmail(email)).toMatchObject({ emailVerified: true });

    // The link works once: a second press makes no second session and lands on the page's own words.
    const again = await pressed(h, signInConfirm, page, form);
    expect(again.status).toBe(302);
    const back = new URL(again.headers.get("Location") ?? "", "https://foxing.app");
    expect(back.pathname).toBe("/sign-in/confirm");
    expect(sessionCookie(again)).toBe("");
    expect(await db().select().from(schema.session)).toHaveLength(1);
    expect(await opened(h, signInConfirm, back.href)).toEqual({ problem: "used" });
    expect(await opened(h, signInConfirm, back.href, cookie)).toEqual({ problem: "signed-in" });
  });

  it("writes on the new account which listing sent it, from the link or from the browser's cookie", async () => {
    const h = await withBotCheck("test-secret-value-for-link-sources");
    /** Asks from a browser that `via` sent, and presses the button in one holding `cookie`. */
    const join = async (email: string, via: string | null, cookie = "") => {
      expect((await h.ask(email, "human", afterLinkNew("/today", via))).status).toBe(200);
      const url = linkIn(h.sent.at(-1), "/sign-in/confirm");
      const form = Object.fromEntries(new URL(url).searchParams);
      const done = await pressed(h, signInConfirm, url.split("?")[0], form, cookie);
      const to = new URL(done.headers.get("Location") ?? "", "https://foxing.app");
      expect(to.searchParams.get("next")).toBe("/onboarding?next=%2Ftoday");
      return (await userByEmail(email))?.signupSource;
    };
    expect(await join("elsewhere@example.com", "grok-bot")).toBe("grok-bot");
    expect(await join("same@example.com", null, `${VIA_COOKIE}=grok-bot`)).toBe("grok-bot");
    expect(await join("nobody@example.com", null)).toBeNull();
    expect(await join("odd@example.com", "constructor")).toBeNull();
  });

  it("refuses a made-up token and a press with none", async () => {
    const h = await withBotCheck("test-secret-value-for-bad-links");
    const page = "https://foxing.app/sign-in/confirm";
    const forged = await pressed(h, signInConfirm, page, { token: "made-up", callbackURL: "/me" });
    expect(forged.headers.get("Location")).toContain("error=INVALID_TOKEN");
    expect(sessionCookie(forged)).toBe("");
    expect((await pressed(h, signInConfirm, page, {})).status).toBe(400);
    expect(await opened(h, signInConfirm, page)).toEqual({ problem: "missing" });
    expect(await db().select().from(schema.session)).toEqual([]);
  });

  it("never sends the person to another site after sign-in", async () => {
    const h = await withBotCheck("test-secret-value-for-open-redirect");
    const res = await h.post(
      "/sign-in/magic-link",
      { email: "redirected@example.com", callbackURL: "https://evil.example/steal" },
      "",
      { "x-captcha-response": "human" },
    );
    expect(res.status).toBe(403);
    expect(h.sent).toEqual([]);
  });
});

describe("changing the email, to its end", () => {
  it("takes the button on both mailed pages, and opening either changes nothing", async () => {
    const h = await signInHarness("test-secret-value-for-both-links");
    const [from, to] = ["two-step@example.com", "two-step-new@example.com"];
    const cookie = await h.signIn(from);
    const { id } = await userByEmail(from);
    expect((await h.post("/change-email", { newEmail: to }, cookie)).status).toBe(200);
    const page = "https://foxing.app/email/confirm";

    // First mail, to the current address: approve.
    expect(h.sent.at(-1)?.to).toBe(from);
    const first = new URL(linkIn(h.sent.at(-1), "/email/confirm"));
    const mails = h.sent.length;
    expect(await opened(h, emailConfirm, first.href)).toMatchObject({ done: null, problem: null });
    expect(h.sent).toHaveLength(mails);
    const approved = await pressed(h, emailConfirm, page, {
      token: first.searchParams.get("token") ?? "",
    });
    expect(approved.headers.get("Location")).toBe("/email/confirm?done=approved");
    // Approved is not changed: the account still has its old address.
    expect(await userByEmail(from)).toMatchObject({ id });
    expect(await userByEmail(to)).toBeUndefined();

    // Second mail, to the new address: confirm.
    await vi.waitFor(() => expect(h.sent.at(-1)?.to).toBe(to));
    const second = new URL(linkIn(h.sent.at(-1), "/email/confirm"));
    expect(await opened(h, emailConfirm, second.href)).toMatchObject({ done: null, problem: null });
    expect(await userByEmail(to)).toBeUndefined();
    const changed = await pressed(h, emailConfirm, page, {
      token: second.searchParams.get("token") ?? "",
    });
    expect(changed.headers.get("Location")).toBe("/email/confirm?done=changed");
    expect(await userByEmail(to)).toMatchObject({ id, emailVerified: true });
    expect(await userByEmail(from)).toBeUndefined();
  });

  it("is not moved by the second link alone, a made-up token, or a press with none", async () => {
    const h = await signInHarness("test-secret-value-for-email-refusals");
    const from = "stays-put@example.com";
    const cookie = await h.signIn(from);
    await h.post("/change-email", { newEmail: "thief@example.com" }, cookie);
    const page = "https://foxing.app/email/confirm";

    const forged = await pressed(h, emailConfirm, page, { token: "made.up.token" });
    expect(forged.headers.get("Location")).toContain("error=");
    expect((await pressed(h, emailConfirm, page, {})).status).toBe(400);
    expect(await opened(h, emailConfirm, page)).toMatchObject({ problem: "missing" });
    expect(await userByEmail(from)).toBeDefined();
    expect(await userByEmail("thief@example.com")).toBeUndefined();
    // Only the first mail went out, to the address the account already has.
    expect(h.sent.map((m) => m.to).filter((to) => to === "thief@example.com")).toEqual([]);
  });
});

describe("Better Auth's own doors", () => {
  it("are shut: an account is deleted only through the API, and no verification mail is sent on request", async () => {
    const h = await signInHarness("test-secret-value-for-shut-doors");
    const email = "kept-reader@example.com";
    const cookie = await h.signIn(email);
    const mails = h.sent.length;

    for (const [path, body] of [
      ["/delete-user", {}],
      ["/delete-user/callback", {}],
      ["/send-verification-email", { email }],
      // The code plugin's own paths: an email is changed only by the two links.
      ["/email-otp/request-email-change", { newEmail: "new@example.com" }],
      ["/email-otp/verify-email", { email, otp: "000000" }],
    ] as const)
      expect((await h.post(path, body, cookie)).status, path).toBe(404);

    expect(await userByEmail(email)).toBeDefined();
    // There are no passwords: nobody signs up or in with one.
    const password = { email: "new@example.com", password: "password-1234", name: "New" };
    for (const path of ["/sign-up/email", "/sign-in/email"])
      expect((await h.post(path, password)).ok, path).toBe(false);

    expect(await userByEmail("new@example.com")).toBeUndefined();
    expect(await sessionsOf(h, cookie)).toHaveLength(1);
    expect(h.sent).toHaveLength(mails);
  });
});

describe("Settings: sign out another device", () => {
  async function twoDevices(secret: string, email: string) {
    const h = await signInHarness(secret);
    const here = await h.signIn(email);
    const there = await h.signIn(email);
    const user = await userByEmail(email);
    await db()
      .insert(schema.profiles)
      .values({ id: user.id, username: user.id.slice(0, 12) });
    const rows = await sessionsOf(h, here);
    const current = (await h.auth.api.getSession({ headers: new Headers({ cookie: here }) }))
      ?.session;
    const other = rows.find((row) => row.id !== current?.id);
    if (!other) throw new Error("no second session");
    const signOut = (session: string, cookie = here) =>
      pressed(h, settings, "https://foxing.app/settings", { session }, cookie);
    return { h, here, there, user, other, signOut };
  }

  it("ends that session by its id, and no one else's", async () => {
    const { h, here, there, other, signOut } = await twoDevices(
      "test-secret-value-for-settings-revoke",
      "two-devices@example.com",
    );
    const stranger = await h.signIn("stranger-device@example.com");
    const [theirs] = await sessionsOf(h, stranger);

    // Another person's session id is not theirs to end.
    expect(await signOut(theirs.id)).toEqual({ revoked: false });
    expect(await signOut("no-such-session")).toEqual({ revoked: false });
    expect(await sessionsOf(h, stranger)).toHaveLength(1);
    expect(await sessionsOf(h, here)).toHaveLength(2);

    expect(await signOut(other.id)).toEqual({ revoked: true });
    expect(await sessionsOf(h, here)).toHaveLength(1);
    expect(await h.auth.api.getSession({ headers: new Headers({ cookie: there }) })).toBeNull();
    expect(await h.auth.api.getSession({ headers: new Headers({ cookie: here }) })).not.toBeNull();
  });

  it("asks for a new sign-in when the last one is over 10 minutes old, and ends nothing", async () => {
    const { h, here, there, user, other, signOut } = await twoDevices(
      "test-secret-value-for-settings-stale",
      "stale-devices@example.com",
    );
    await ageSessions(user.id, 11);
    const res = await signOut(other.id);
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/login?next=%2Fsettings");
    expect(await h.auth.api.getSession({ headers: new Headers({ cookie: there }) })).not.toBeNull();
    expect(await h.auth.api.getSession({ headers: new Headers({ cookie: here }) })).not.toBeNull();
  });

  it("sends a signed-out post to sign in", async () => {
    const { signOut, other } = await twoDevices(
      "test-secret-value-for-settings-anon",
      "anon-devices@example.com",
    );
    const res = await signOut(other.id, "");
    expect(res.headers.get("Location")).toBe("/login?next=%2Fsettings");
  });
});
