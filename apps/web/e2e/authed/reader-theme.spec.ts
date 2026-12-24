import { expect, test } from "@playwright/test";

const SLUG = process.env.E2E_BOOK_SLUG ?? "said-the-fisherman-pickthall";

test("on a dark device the reader opens dark from a click, and the site stays dark after it", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(`/books/${SLUG}`, { waitUntil: "networkidle" });
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  await page.locator(`main a[href="/read/${SLUG}"]`).first().click();
  await expect(page).toHaveURL(`/read/${SLUG}`);
  await expect(page.getByRole("button", { name: "Aa, text settings" })).toBeVisible();
  await expect.poll(theme).toBe("dark");
  await page.goBack({ waitUntil: "networkidle" });
  await expect.poll(theme).toBe("dark");
});
