// One-time seed of the PERSISTENT verified e2e account that the signed-in Playwright specs
// sign in as. For the live one, run it after scripts/seed-e2e-passkeys.mjs has made the passkey.
//
// Env: E2E_PASSKEY_PRIVATE_KEY and E2E_SEED_BASE_URL (or PLAYWRIGHT_BASE_URL); optionally
// E2E_EMAIL, E2E_USERNAME, and E2E_D1_REMOTE=true for the live D1 (e2e-account.mjs).
import { EMAILS, seedAccount } from "./e2e-account.mjs";

await seedAccount({
  email: EMAILS.free,
  name: "Foxing E2E",
  username: process.env.E2E_USERNAME ?? "foxing_e2e",
});
