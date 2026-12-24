import { expect, test } from "@playwright/test";

// Today, the first page a signed-in reader lands on, reached and read through the visible page only.
test.describe("today (signed in)", () => {
  test("opens on tonight and leads to a read or a book", async ({ page }) => {
    await page.goto("/today", { waitUntil: "networkidle" });
    await expect(
      page.getByRole("heading", { level: 1, name: /^(today|tonight), |, pick a book\.$/i }),
    ).toBeVisible();
    // Whatever this account is in the middle of, the page leads somewhere: its read, its book, or the way to one.
    await expect(page.getByRole("main").getByRole("link").first()).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("Clubs leads to the reads and to starting one", async ({ page }) => {
    await page.goto("/today", { waitUntil: "networkidle" });
    await page.getByRole("banner").getByRole("link", { name: "Clubs", exact: true }).click();
    await page.getByRole("main").getByRole("link", { name: "Find a read", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Reads" })).toBeVisible();
    await page.getByRole("link", { name: /^start a read$/i }).click();
    await expect(page.getByRole("heading", { level: 1, name: /start a read/i })).toBeVisible();
  });

  test("the account menu reaches friends, and Me reaches the reading record", async ({ page }) => {
    await page.goto("/today", { waitUntil: "networkidle" });
    const menu = page.getByRole("banner");
    await menu.getByRole("button", { name: /your account/i }).click();
    await menu.getByRole("link", { name: "Friends", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Friends" })).toBeVisible();
    await menu.getByRole("button", { name: /your account/i }).click();
    await menu
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Me", exact: true })
      .click();
    await expect(page).toHaveURL(/\/me$/);
    await page.getByRole("main").getByRole("link", { name: "Diary", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Your diary" })).toBeVisible();
  });
});
