import { expect, test } from "@playwright/test";

// Today, the first page a signed-in reader lands on, reached and read through the visible page only.
test.describe("today (signed in)", () => {
  test("greets the reader and offers the chapter, the book or the way to a read", async ({
    page,
  }) => {
    await page.goto("/today", { waitUntil: "networkidle" });
    await expect(
      page.getByRole("heading", { level: 1, name: /^good (morning|afternoon|evening), \S+/i }),
    ).toBeVisible();
    // Whatever this account is in the middle of, the page ends in one thing to do next.
    await expect(
      page
        .getByRole("main")
        .getByRole("link", {
          name: /read today's chapter|join the talk|open book|find a read|browse the library/i,
        })
        .first(),
    ).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("the menu's Reads leads to starting a read", async ({ page }) => {
    await page.goto("/today", { waitUntil: "networkidle" });
    await page.getByRole("banner").getByRole("link", { name: "Reads", exact: true }).click();
    await page.getByRole("link", { name: /^start a read$/i }).click();
    await expect(page.getByRole("heading", { level: 1, name: /start a read/i })).toBeVisible();
  });
});
