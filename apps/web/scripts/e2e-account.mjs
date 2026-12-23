// Shared by the e2e seed scripts and the Stripe sandbox run: makes one persistent e2e account
// ready to sign in and use. The user row and its e2e passkey go straight into D1 (Foxing has no
// passwords, and a new reader's first sign-in is an email link no script can click), then the
// script signs in with the passkey and onboards the account so authed pages do not bounce to
// /onboarding. Idempotent: an existing account keeps its row and gets its passkey again.
//
// Every script writes the local D1. E2E_D1_REMOTE=true writes the live one (E2E_D1_NAME, default foxing).
import { execFileSync } from "node:child_process";
import { passkeyRowSql, privateKey, signInWithPasskey } from "../e2e/passkey.ts";

export const remote = process.env.E2E_D1_REMOTE === "true";

/** The persistent accounts: a free reader, a Plus one, and the two others of the shared-notes specs. */
export const EMAILS = {
  free: process.env.E2E_EMAIL ?? "e2e@foxing.app",
  plus: process.env.E2E_PLUS_EMAIL ?? "e2e-plus@foxing.app",
  b: process.env.E2E_B_EMAIL ?? "e2e-b@foxing.app",
  c: process.env.E2E_C_EMAIL ?? "e2e-c@foxing.app",
};

/** Runs one statement and returns its rows. */
export function d1(sql) {
  const db = ["d1", "execute", process.env.E2E_D1_NAME ?? "foxing"];
  const out = execFileSync(
    "npx",
    ["wrangler", ...db, remote ? "--remote" : "--local", "--json", "--command", sql],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  return JSON.parse(out)[0].results;
}

export async function seedAccount({
  base = process.env.E2E_SEED_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL,
  email,
  name,
  username,
}) {
  if (!base) throw new Error("Set E2E_SEED_BASE_URL to the site whose D1 this writes.");
  for (const value of [email, name, username])
    if (value.includes("'")) throw new Error(`${value}: a quote cannot go into the SQL.`);
  const passkey = passkeyRowSql(email, privateKey());
  d1(
    "INSERT OR IGNORE INTO user (id, name, email, email_verified, created_at, updated_at) " +
      `VALUES ('${crypto.randomUUID()}', '${name}', '${email}', 1, unixepoch()*1000, unixepoch()*1000);`,
  );
  d1(`UPDATE user SET email_verified = 1 WHERE email = '${email}';`);
  d1(passkey);

  const headers = { cookie: await signInWithPasskey(base, email), origin: new URL(base).origin };
  const onboard = await fetch(new URL("/api/v1/me/onboard", base), {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ username }),
  });
  // A 409 is an account onboarded before, or a username someone else holds: only the profile tells.
  const me = await (await fetch(new URL("/api/v1/me", base), { headers })).json();
  if (!me.profile)
    throw new Error(
      `${email} has no profile: onboarding as ${username} answered ${onboard.status}.`,
    );
  console.log(
    `${email} is ready (${remote ? "live" : "local"} D1, username ${me.profile.username}).`,
  );
}
