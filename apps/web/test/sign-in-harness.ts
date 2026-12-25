import { env } from "cloudflare:test";
import { schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { expect } from "vitest";
import { getAuth } from "../app/lib/auth.server";
import { cookiesFrom, db } from "./test-api";

let harnesses = 0;

/** Foxing's auth with its mail caught in `sent`, a POST to /api/auth, and a sign-in by code
 *  that answers the session cookie (the device cookie, sessionDetails, comes with it). Each
 *  harness is its own address (cf-connecting-ip), so the per-IP sign-in limit is its own. */
export async function signInHarness(secret: string, settings: Partial<Env> = {}) {
  const ip = `203.0.113.${++harnesses}`;
  const sent: Array<{ to: string; subject: string; text: string }> = [];
  const testEnv = {
    ...env,
    BETTER_AUTH_URL: "https://foxing.app",
    BETTER_AUTH_SECRET: secret,
    EMAIL_FROM: "hello@example.com",
    EMAIL: { send: async (m: (typeof sent)[number]) => void sent.push(m) },
    ...settings,
  } as unknown as Env;
  const auth = await getAuth(testEnv);
  const post = (path: string, body: object, cookie = "", headers: Record<string, string> = {}) =>
    auth.handler(
      new Request(`https://foxing.app/api/auth${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: "https://foxing.app",
          "cf-connecting-ip": ip,
          cookie,
          ...headers,
        },
        body: JSON.stringify(body),
      }),
    );
  const signIn = async (email: string) => {
    const ask = await post("/email-otp/send-verification-otp", { email, type: "sign-in" });
    const otp = sent.at(-1)?.text.match(/\b(\d{6})\b/)?.[1];
    // The code only works with the cookie the request that mailed it set.
    const codeCookie = cookiesFrom(ask);
    const res = await post("/sign-in/email-otp", { email, otp }, codeCookie);
    expect(res.status).toBe(200);
    return (
      res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .find((c) => c.includes("session_token")) ?? ""
    );
  };
  return { sent, testEnv, auth, post, signIn, ip };
}

export const userByEmail = async (email: string) =>
  (await db().select().from(schema.user).where(eq(schema.user.email, email)))[0];

/** Makes every session of the user `minutes` old, as if they had signed in that long ago. */
export async function ageSessions(userId: string, minutes: number) {
  await db()
    .update(schema.session)
    .set({ createdAt: new Date(Date.now() - minutes * 60_000) })
    .where(eq(schema.session.userId, userId));
}
