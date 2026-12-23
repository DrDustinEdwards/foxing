// Gives the live e2e accounts their passkey. Run once (and again to rotate the key) from
// apps/web, signed in to wrangler and gh, with E2E_D1_REMOTE=true. It makes a new P-256 key
// unless E2E_PASSKEY_PRIVATE_KEY is already set, writes each account's public key to D1, then
// stores the key as the repo's E2E_PASSKEY_PRIVATE_KEY Actions secret through gh (it is never
// printed). A local D1 takes any key: set E2E_PASSKEY_PRIVATE_KEY and run seed-e2e-user.mjs.
import { execSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { passkeyRowSql, privateKey } from "../e2e/passkey.ts";
import { d1, EMAILS, remote } from "./e2e-account.mjs";

if (!remote) throw new Error("This replaces the live accounts' key: set E2E_D1_REMOTE=true.");

process.env.E2E_PASSKEY_PRIVATE_KEY ||= generateKeyPairSync("ec", { namedCurve: "P-256" })
  .privateKey.export({ format: "der", type: "pkcs8" })
  .toString("base64");
for (const email of Object.values(EMAILS)) d1(passkeyRowSql(email, privateKey()));
execSync("gh secret set E2E_PASSKEY_PRIVATE_KEY --repo DrDustinEdwards/foxing", {
  input: process.env.E2E_PASSKEY_PRIVATE_KEY,
  stdio: ["pipe", "inherit", "inherit"],
});
