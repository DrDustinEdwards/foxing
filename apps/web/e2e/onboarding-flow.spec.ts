import { expect, test } from "@playwright/test";
import { d1, putUser, signInThroughLogin } from "./passkey";

// The lasting e2e accounts are onboarded already, so this spec makes an account of its own for the two-step flow. Making and
// deleting it are rows written in the local D1, because a new reader's first sign-in is an email link and nothing here can open an
// inbox. It runs on the pull request only: against the live site it would need a key that can write every live database. The sign-in
// and the flow go through visible controls only.
test.describe("onboarding (an account of its own)", () => {
  // A .invalid address never resolves, and site-runtime's sendEmail refuses to mail one, so its notices cannot bounce.
  const email = `e2e-onboard-${Date.now().toString(36)}@foxing.invalid`;

  // Whatever failed, the account goes, and everything of it with it; a delete that fails fails the test.
  test.afterEach(() => {
    d1(`DELETE FROM user WHERE email = '${email}';`);
  });

  test("signs in, walks the two-step flow through visible UI, and lands in the book with reading set", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    putUser(email, "E2E Onboard");

    // Sign in through the visible passkey button. A fresh account has no profile; /me's loader
    // redirects it to /onboarding.
    await signInThroughLogin(page, email, baseURL!);
    await expect(page).toHaveURL(/\/onboarding/);

    // The label's accessible name includes the helper text under the field, so match a prefix, not the full string.
    const username = `e2eonb${Date.now().toString(36)}`;
    await page.getByLabel(/^username/i).fill(username);
    await page.getByRole("button", { name: /^continue$/i }).click();

    // Step 2: the starter-book handoff.
    await expect(page.getByRole("heading", { name: /start your first book/i })).toBeVisible();
    const startButtons = page.getByRole("button", { name: /^start reading$/i });
    await expect(startButtons.first()).toBeVisible();
    await startButtons.first().click();

    // "Start reading" opens the book in the reader.
    await expect(page).toHaveURL(/\/read\/[a-z0-9-]+$/);
    await expect(page.getByRole("alert")).toHaveCount(0);

    // The book's own page shows what was saved.
    await page.goto(new URL(page.url()).pathname.replace("/read/", "/books/"));

    // The status control is SSR'd from the real D1 row: "Reading" here proves the
    // write actually persisted, not just optimistic client state.
    const shelf = page.getByRole("group", { name: "Shelf" });
    await expect(shelf.getByRole("radio", { name: "Reading" })).toBeChecked();
  });
});
