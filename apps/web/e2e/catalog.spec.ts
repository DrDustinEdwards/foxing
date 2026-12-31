import { expect, test } from "@playwright/test";
import { expectNoSeriousViolations } from "./helpers";

test.describe("public catalog flows", () => {
  test("browse -> filter -> open a book page", async ({ page }) => {
    await page.goto("/books");
    await expect(page.getByRole("heading", { name: "Books", level: 1 })).toBeVisible();

    // Apply a genre filter (first genre facet). URL gains ?subject and grid stays populated.
    await page.getByText("Filter and sort").click();
    const firstGenre = page.locator('main a[href*="subject="]').first();
    await firstGenre.click();
    await expect(page).toHaveURL(/[?&]subject=/);

    // Open the first book in the grid.
    const firstBook = page.locator('main a[href^="/books/"]').first();
    await firstBook.click();
    await expect(page).toHaveURL(/\/books\/[a-z0-9-]+$/);
    await expect(page.locator("h1")).toBeVisible();

    // JSON-LD is valid JSON: the Book, and exactly one BreadcrumbList (Prelum's graph).
    const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
    const types = ld
      .flatMap((t) => JSON.parse(t)["@graph"] ?? [JSON.parse(t)])
      .map((n) => n["@type"]);
    expect(types).toContain("Book");
    expect(types.filter((t) => t === "BreadcrumbList")).toHaveLength(1);

    // The old site's /book/<slug> address lands on the same page.
    const own = new URL(page.url()).pathname;
    await page.goto(own.replace("/books/", "/book/"));
    await expect(page).toHaveURL(new RegExp(`${own}$`));
  });

  test("search-as-you-type suggests books", async ({ page }) => {
    await page.goto("/search");
    await page.getByRole("combobox").fill("pride");
    await expect(page.getByRole("option").first()).toBeVisible();
  });

  test("book page has no serious accessibility violations (WCAG AA)", async ({ page }) => {
    await page.goto("/books");
    const firstBook = page.locator('main a[href^="/books/"]').first();
    await firstBook.click();
    await expect(page.locator("h1")).toBeVisible();

    await expectNoSeriousViolations(page);
  });

  // 135 chapters: one bar each in the Chapters chart, which must give way rather than widen the page.
  test("a long book's page fits a phone @live", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/books/moby-dick-melville");
    await expect(page.locator("h1")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });

  test("browse page has no serious accessibility violations (WCAG AA)", async ({ page }) => {
    await page.goto("/books");
    await expect(page.getByRole("heading", { name: "Books", level: 1 })).toBeVisible();
    await expectNoSeriousViolations(page);
  });
});
