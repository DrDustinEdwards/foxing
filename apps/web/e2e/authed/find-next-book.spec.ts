import { expect, test } from "@playwright/test";

test.describe("find next book (signed in)", () => {
  test("renders recommended books, each with a reason", async ({ page }) => {
    await page.goto("/find-next-book", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /find your next book/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /^refresh$/i })).toBeVisible();

    const books = page.locator(".cap-card").filter({ has: page.getByTestId("rec-reason") });
    await expect(books.first()).toBeVisible();
    for (const book of await books.all()) {
      await expect(book.getByTestId("rec-reason")).toHaveText(/\S/);
      await expect(book.getByRole("link").first()).toHaveAttribute("href", /^\/books\/./);
    }
  });
});
