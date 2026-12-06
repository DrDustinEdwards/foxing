import { defineConfig, devices } from "@playwright/test";

// E2E runs against a deployed target (the workers.dev preview by default), which is
// backed by the real catalog D1. Override with PLAYWRIGHT_BASE_URL. In CI the e2e job
// runs after deploy against the live preview URL.
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "https://foxing.dustin-edwards.workers.dev";

// Signed-in specs live in e2e/authed and reuse a session captured by auth.setup.ts,
// which signs in through the real login form. Public specs live in e2e/ and run
// anonymously. Splitting them keeps the public suite independent of the e2e account.
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  // No retries: a test that fails once is a flaky test or a real defect, and a retry that passes would hide both.
  retries: 0,
  reporter: process.env.CI ? "list" : "html",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/, use: { ...devices["Desktop Chrome"] } },
    // The Plus account setup (club specs need Plus to create a club).
    {
      name: "setup-plus",
      testMatch: /auth-plus\.setup\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    // The extra accounts (B, C) for the three-account social-reading gate.
    {
      name: "setup-social",
      testMatch: /auth-social\.setup\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "public",
      testIgnore: [
        "**/auth.setup.ts",
        "**/auth-plus.setup.ts",
        "**/auth-social.setup.ts",
        "**/authed/**",
        "**/authed-plus/**",
        "**/authed-social/**",
      ],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "authed",
      testDir: "./e2e/authed",
      use: { ...devices["Desktop Chrome"], storageState: "e2e/.auth/user.json" },
      dependencies: ["setup"],
    },
    {
      name: "authed-plus",
      testDir: "./e2e/authed-plus",
      use: { ...devices["Desktop Chrome"], storageState: "e2e/.auth/plus.json" },
      // social-feed.spec.ts opens a second context from the plain account's session, which only `setup` writes.
      dependencies: ["setup-plus", "setup"],
    },
    // The three-account social-reading gate opens its own contexts (A=plus, B, C) from
    // the saved sessions, so the project itself needs both the Plus and the social
    // setups. It carries no default storageState (the spec picks per account).
    {
      name: "authed-social",
      testDir: "./e2e/authed-social",
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup-plus", "setup-social"],
    },
  ],
});
