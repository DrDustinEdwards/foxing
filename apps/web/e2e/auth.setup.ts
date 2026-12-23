import { expect, test as setup } from "@playwright/test";
import { signInThroughLogin } from "./passkey";

// Signs each e2e account in as a person does, by clicking "Sign in with a passkey" on the login page (the passkey lives in
// Chromium's virtual authenticator), and saves the browser's own session for the specs. The accounts are made by
// scripts/seed-e2e-*.mjs. A missing address fails, never skips: a skipped signed-in suite once let a broken flow ship.
for (const [tag, address, session] of [
  ["@free", "E2E_EMAIL", "user"],
  ["@plus", "E2E_PLUS_EMAIL", "plus"],
  ["@social", "E2E_B_EMAIL", "social-b"],
  ["@social", "E2E_C_EMAIL", "social-c"],
] as const) {
  setup(`${address} signs in on the login page`, { tag }, async ({ page, baseURL }) => {
    const email = process.env[address];
    if (!email || !baseURL) {
      throw new Error(`${address} is not set (e2e/README.md). \`--project=public\` needs none.`);
    }
    await signInThroughLogin(page, email, baseURL);
    // The accounts are onboarded, so a real sign-in leaves /login for a page with the account button.
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByRole("button", { name: /your account/i })).toBeVisible();
    await page.context().storageState({ path: `e2e/.auth/${session}.json` });
  });
}
