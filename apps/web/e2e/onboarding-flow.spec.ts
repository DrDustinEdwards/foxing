import { expect, test } from "@playwright/test";
import { d1, putUser, signInThroughLogin } from "./passkey";

// The lasting e2e accounts are onboarded already, so this spec makes an account of its own for the two-step flow. Making and
// deleting it are rows written in D1 (the local one unless E2E_D1_REMOTE=true), because a new reader's first sign-in is an email
// link and nothing here can open an inbox. The sign-in and the flow go through visible controls only.
test.describe("onboarding (an account of its own)", { tag: "@live" }, () => {
  // A .invalid address never resolves, and site-runtime's sendEmail refuses to mail one, so its notices cannot bounce.
  const email = `e2e-onboard-${Date.now().toString(36)}@foxing.invalid`;

  // Whatever failed, the account goes, and everything of it with it; a delete that fails fails the test.
  test.afterEach(() => {
    d1(`DELETE FROM user WHERE email = '${email}';`);
  });

  test("signs in, walks the two-step flow through visible UI, and lands on the book with reading set", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    putUser(email, "E2E Onboard");
    // D1's read replica can lag behind the rows just written; wait until the passkey shows.
    const passkeys = `SELECT p.id FROM passkey p JOIN user u ON u.id = p.user_id WHERE u.email = '${email}';`;
    await expect.poll(() => d1(passkeys)).toHaveLength(1);

    // Sign in through the visible passkey button. A fresh account has no profile; /me's loader
    // redirects it to /onboarding.
    await signInThroughLogin(page, email, baseURL!);
    await expect(page).toHaveURL(/\/onboarding/);

    // The label's accessible name includes the helper text ("Username Letters,
    // numbers, and underscores."), so match a prefix, not the full string.
    const username = `e2eonb${Date.now().toString(36)}`;
    await page.getByLabel(/^username/i).fill(username);
    await page.getByRole("button", { name: /^continue$/i }).click();

    // Step 2: the starter-book handoff.
    await expect(page.getByRole("heading", { name: /start your first book/i })).toBeVisible();
    const startButtons = page.getByRole("button", { name: /^start reading$/i });
    await expect(startButtons.first()).toBeVisible();
    await startButtons.first().click();

    // Lands on the book's page.
    await expect(page).toHaveURL(/\/books\/[a-z0-9-]+$/);
    await expect(page.getByRole("alert")).toHaveCount(0);

    // The status control is SSR'd from the real D1 row: "Reading" here proves the
    // write actually persisted, not just optimistic client state.
    const shelf = page.getByRole("group", { name: "Shelf" });
    await expect(shelf.getByRole("radio", { name: "Reading" })).toBeChecked();
  });
});
