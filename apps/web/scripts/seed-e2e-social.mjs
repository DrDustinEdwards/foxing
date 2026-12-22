// One-time seed for the three-reader gate on shared notes (e2e/authed-social): the two accounts beside the Plus one.
//   A = the existing Plus e2e account (E2E_PLUS_EMAIL, seeded by seed-e2e-plus-user)
//   B = a free account (E2E_B_EMAIL), C = a free account (E2E_C_EMAIL)
// The read A leads and B's seat in it are made by the test itself, through the readers' own calls to the site.
//
// Required env:
//   E2E_B_EMAIL / E2E_C_EMAIL             B's and C's emails (also CI secrets)
//   E2E_PASSKEY_PRIVATE_KEY               the e2e passkey (also a CI secret)
//   E2E_SEED_BASE_URL                     the deployed preview URL (or PLAYWRIGHT_BASE_URL)
// Optional:
//   E2E_B_USERNAME / E2E_C_USERNAME       profile usernames (default foxing_e2e_b / _c)
//   E2E_D1_NAME                           D1 name (default foxing)
//   E2E_D1_LOCAL=true                     operate on the LOCAL D1 instead of --remote
import { seedAccount } from "./e2e-account.mjs";

const base = process.env.E2E_SEED_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL;

const accounts = [
  {
    key: "B",
    email: process.env.E2E_B_EMAIL,
    username: process.env.E2E_B_USERNAME ?? "foxing_e2e_b",
    name: "Foxing E2E B",
  },
  {
    key: "C",
    email: process.env.E2E_C_EMAIL,
    username: process.env.E2E_C_USERNAME ?? "foxing_e2e_c",
    name: "Foxing E2E C",
  },
];

if (!base || accounts.some((a) => !a.email)) {
  console.error("Set E2E_B_EMAIL, E2E_C_EMAIL, E2E_PASSKEY_PRIVATE_KEY and E2E_SEED_BASE_URL.");
  process.exit(1);
}

// B and C, verified and onboarded, the same way the Plus account is seeded.
for (const a of accounts) {
  await seedAccount({ base, email: a.email, name: a.name, username: a.username });
}

console.log("E2E social accounts ready: B and C.");
