import { expect, test } from "@playwright/test";

// The persistent e2e account is free tier. Starting a book club and leading a read are FREE: a free user gets the usable form at
// /clubs/new and at /reads/new, never a paywall. Plus gates the AI companion, never clubs or reads.
test.describe("clubs and reads (signed in, free tier)", () => {
  test("a free user gets the start-a-club form, not a paywall", async ({ page }) => {
    await page.goto("/clubs/new");
    await expect(page.getByRole("heading", { name: /start a book club/i })).toBeVisible();
    await expect(page.getByLabel("Name", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^start the club$/i })).toBeVisible();
    await expect(page.getByRole("dialog", { name: /foxing plus/i })).toHaveCount(0);
  });

  test("a free user gets the start-a-read form, not a paywall", async ({ page }) => {
    await page.goto("/reads/new");
    await expect(page.getByRole("heading", { name: /start a read/i })).toBeVisible();
    await expect(page.getByLabel("Title")).toBeVisible();
    await expect(page.getByRole("button", { name: /^start the draft$/i })).toBeVisible();
    await expect(page.getByRole("dialog", { name: /foxing plus/i })).toHaveCount(0);
  });
});
