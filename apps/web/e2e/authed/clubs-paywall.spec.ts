import { expect, test } from "@playwright/test";

// The persistent e2e account is free tier. Leading a read is FREE: a free user on /reads/new (where the old
// /clubs/new now lands) gets the usable form, never a paywall. Plus gates the AI companion, never reads.
test.describe("reads (signed in, free tier)", () => {
  test("a free user gets the start-a-read form, not a paywall", async ({ page }) => {
    await page.goto("/clubs/new");
    await expect(page).toHaveURL(/\/reads\/new$/);
    await expect(page.getByRole("heading", { name: /start a read/i })).toBeVisible();
    await expect(page.getByLabel("Title")).toBeVisible();
    await expect(page.getByRole("button", { name: /^start the draft$/i })).toBeVisible();
    // No Plus paywall dialog is shown for a club action.
    await expect(page.getByRole("dialog", { name: /foxing plus/i })).toHaveCount(0);
  });
});
