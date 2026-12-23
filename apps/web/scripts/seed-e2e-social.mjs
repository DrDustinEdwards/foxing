// One-time seed for the three-reader gate on shared notes (e2e/authed-social): the free accounts
// B and C beside the Plus one (A, seed-e2e-plus-user.mjs). The read A leads and B's seat in it
// are made by the test itself, through the readers' own calls to the site.
//
// Env: as in seed-e2e-user.mjs, with E2E_B_EMAIL, E2E_C_EMAIL, E2E_B_USERNAME and E2E_C_USERNAME.
import { EMAILS, seedAccount } from "./e2e-account.mjs";

for (const [key, username] of [
  ["b", process.env.E2E_B_USERNAME ?? "foxing_e2e_b"],
  ["c", process.env.E2E_C_USERNAME ?? "foxing_e2e_c"],
])
  await seedAccount({ email: EMAILS[key], name: `Foxing E2E ${key.toUpperCase()}`, username });
