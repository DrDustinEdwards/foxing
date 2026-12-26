import { defineConfig, devices } from "@playwright/test";

const desktop = devices["Desktop Chrome"];

// The specs run against a server already up: a local one unless PLAYWRIGHT_BASE_URL names another. The CI run after a
// deploy names the live site, where the signed-in specs write as their own accounts. The projects are in e2e/README.md.
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  expect: { timeout: 10_000 },
  // One at a time: the signed-in specs share four lasting accounts, and one spec changes what another reads.
  workers: 1,
  // No retries: a test that fails once is a flaky test or a real defect, and a retry that passes would hide both.
  retries: 0,
  reporter: process.env.CI ? "list" : "html",
  use: {
    ...desktop,
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:5173",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "setup", testMatch: "**/auth.setup.ts" },
    { name: "setup-plus", testMatch: "**/auth-plus.setup.ts" },
    { name: "setup-social", testMatch: "**/auth-social.setup.ts" },
    {
      name: "public",
      testIgnore: ["**/authed*/**", "**/extension/**", "**/onboarding-flow.spec.ts"],
    },
    // The Chrome extension, built first (`npm run build:extension`), in a browser of its own.
    { name: "extension", testDir: "./e2e/extension" },
    { name: "onboarding", testMatch: "**/onboarding-flow.spec.ts" },
    {
      name: "authed",
      testDir: "./e2e/authed",
      use: { storageState: "e2e/.auth/user.json" },
      dependencies: ["setup"],
    },
    {
      name: "authed-plus",
      testDir: "./e2e/authed-plus",
      use: { storageState: "e2e/.auth/plus.json" },
      // social-feed.spec.ts and report.spec.ts open a second context from the free account's session.
      dependencies: ["setup-plus", "setup"],
    },
    // Its specs open a context for each account, so it has no session of its own.
    {
      name: "authed-social",
      testDir: "./e2e/authed-social",
      dependencies: ["setup-plus", "setup-social"],
    },
  ],
});
