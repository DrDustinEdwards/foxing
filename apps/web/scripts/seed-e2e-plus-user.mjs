// One-time seed of the PERSISTENT Plus e2e account: the one e2e/authed-plus signs in as, and
// reader A of e2e/authed-social. A SEPARATE account from the free one, so the free-tier specs
// (which prove the paywall) are never corrupted by a tier flip.
//
// Env: as in seed-e2e-user.mjs, with E2E_PLUS_EMAIL and E2E_PLUS_USERNAME.
import { d1 } from "../e2e/passkey.ts";
import { EMAILS, seedAccount } from "./e2e-account.mjs";

await seedAccount({
  email: EMAILS.plus,
  name: "Foxing E2E Plus",
  username: process.env.E2E_PLUS_USERNAME ?? "foxing_e2e_plus",
});
// The billing webhook writes the tier in production; this is a test-only flip.
d1(
  `UPDATE profiles SET subscription_tier = 'plus' WHERE id = (SELECT id FROM user WHERE email = '${EMAILS.plus}');`,
);
