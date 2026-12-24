import { expect, test } from "@playwright/test";
import { signInThroughLogin } from "./passkey";

/** The setup that signs one e2e account in as a person does and saves the browser's own session for the specs. The accounts
 *  are made by scripts/seed-e2e-*.mjs. A missing address fails, never skips: a skipped signed-in suite once let a broken
 *  flow ship. */
export function saveSession(address: string, session: string) {
  test(`${address} signs in on the login page`, async ({ page, baseURL }) => {
    const email = process.env[address];
    if (!email || !baseURL) {
      throw new Error(`${address} is not set (e2e/README.md). \`--project=public\` needs none.`);
    }
    await signInThroughLogin(page, email, baseURL);
    // The accounts are onboarded, so a real sign-in leaves /login for a page with the account button.
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByRole("button", { name: /your account/i })).toBeVisible();
    // The one-time step before a first shared post or note (components/share-consent.tsx), so no spec depends on having met it.
    expect((await page.request.post("/api/v1/me/share-consent")).ok()).toBe(true);
    await page.context().storageState({ path: `e2e/.auth/${session}.json` });
  });
}
