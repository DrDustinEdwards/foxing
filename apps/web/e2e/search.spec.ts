import { expect, test } from "@playwright/test";
import { expectNoSeriousViolations } from "./helpers";

// Search depth: grouped results, the filter bar, pagination, and the Cmd+K command
// palette. Everything is driven through the visible controls a human clicks.
const query = process.env.E2E_SEARCH_QUERY ?? "fisherman";
// A common word that is near-certain to return more than one page of catalog books.
const broad = "the";

test.describe("search depth", () => {
  test("a query renders grouped book results", async ({ page }) => {
    await page.goto(`/search?q=${encodeURIComponent(query)}`, { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /^books/i })).toBeVisible();
    await expect(page.locator('main a[href^="/books/"]').first()).toBeVisible();
  });

  test("the filter bar narrows the query by era through the visible controls", async ({ page }) => {
    await page.goto(`/search?q=${broad}`, { waitUntil: "networkidle" });
    await page.getByRole("combobox", { name: /^era$/i }).selectOption({ label: "1900 to 1949" });
    await expect(page).toHaveURL(/[?&]era=1900-1949/);
    await expect(page.getByRole("combobox", { name: /^era$/i })).toHaveValue("1900-1949");
    const books = page.getByRole("region", { name: /^books/i }).getByRole("link");
    await expect(books.filter({ hasNotText: /· 19[0-4]\d$/ })).toHaveCount(0);
    await expect(books.first()).toBeVisible();
  });

  test("a search that finds nothing leads to adding the reader's own book", async ({ page }) => {
    await page.goto("/search?q=qzxvjkwpq", { waitUntil: "networkidle" });
    await page.getByText("Still can't find it?").click();
    await expect(page.locator("details").getByRole("link", { name: "Sign in" })).toBeVisible();
    await page.getByRole("link", { name: "Have it as a file instead?" }).click();
    await expect(page).toHaveURL(/\/own-books$/);
  });

  test("a search lists the books Foxing does not carry, to add after signing in", async ({
    page,
  }) => {
    // Answered here, so the run does not rest on Open Library being up; elsewhere.integration.test.ts proves the lookup.
    await page.route("**/api/v1/search/elsewhere*", (route) =>
      route.fulfill({
        json: {
          books: [
            { key: "OL1W", title: "A Book From Afar", author: "Some Writer", year: 2023 },
            { key: "OL2W", title: "Another One", author: "Some Writer", year: null },
          ],
        },
      }),
    );
    await page.goto(`/search?q=${encodeURIComponent(query)}`, { waitUntil: "networkidle" });
    const more = page.getByRole("region", { name: "More books" });
    await expect(more.getByRole("heading", { name: "A Book From Afar" })).toBeVisible();
    await expect(more.getByText(/Some Writer\s·\s2023/)).toBeVisible();
    await expect(more.getByRole("combobox")).toHaveCount(0);
    await expect(more.getByRole("link", { name: "Sign in" })).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test("a search Foxing has nothing for shows the other books, and says nothing was found only when there are none", async ({
    page,
  }) => {
    let books = [{ key: "OL1W", title: "A Book From Afar", author: "Some Writer", year: 2023 }];
    await page.route("**/api/v1/search/elsewhere*", (route) => route.fulfill({ json: { books } }));
    await page.goto("/search?q=qzxvjkwpq", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "A Book From Afar" })).toBeVisible();
    await expect(page.getByText(/Nothing found/)).toHaveCount(0);

    books = [];
    await page.goto("/search?q=qzxvjkwpz", { waitUntil: "networkidle" });
    await expect(page.getByText(/Nothing found for/)).toBeVisible();
  });

  test("an ISBN of another edition of a book Foxing has leads to Foxing's own book", async ({
    page,
  }) => {
    await page.route("**/api/v1/search/elsewhere*", (route) =>
      route.fulfill({
        json: {
          books: [
            {
              key: "OL1W",
              title: "Held Here",
              author: "Some Writer",
              year: 1813,
              slug: "held-here",
            },
          ],
        },
      }),
    );
    await page.goto("/search?q=9780141439518", { waitUntil: "networkidle" });
    const ours = page.getByRole("region", { name: "On Foxing" });
    await expect(ours.getByRole("link", { name: "See it on Foxing" })).toHaveAttribute(
      "href",
      "/books/held-here",
    );
    await expect(page.getByText(/Nothing found|Foxing does not carry these/)).toHaveCount(0);
  });

  test("no list of other books is shown when there are none", async ({ page }) => {
    await page.route("**/api/v1/search/elsewhere*", (route) =>
      route.fulfill({ json: { books: [] } }),
    );
    await page.goto(`/search?q=${encodeURIComponent(query)}`, { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /^books/i })).toBeVisible();
    await expect(page.getByText("More books")).toHaveCount(0);
    await expect(page.getByText("Looking for more books")).toHaveCount(0);
  });

  test("results paginate with crawlable prev/next links", async ({ page }) => {
    await page.goto(`/search?q=${broad}`, { waitUntil: "networkidle" });
    const next = page.getByRole("link", { name: /next/i });
    await expect(next).toBeVisible();
    await next.click();
    await expect(page).toHaveURL(/[?&]page=2/);
    await expect(page.getByRole("link", { name: /previous/i })).toBeVisible();
  });

  test("the command palette opens from the header, searches, and closes", async ({ page }) => {
    await page.goto("/books", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /search foxing/i }).click();

    const dialog = page.getByRole("dialog", { name: /command menu/i });
    await expect(dialog).toBeVisible();

    await dialog.getByRole("combobox").fill(query);
    await expect(dialog.getByRole("option").first()).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("the command palette opens with the Ctrl+K shortcut", async ({ page }) => {
    await page.goto("/books", { waitUntil: "networkidle" });
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog", { name: /command menu/i })).toBeVisible();
  });

  test("the search results page has no serious accessibility violations (WCAG AA)", async ({
    page,
  }) => {
    await page.goto(`/search?q=${encodeURIComponent(query)}`, { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /^books/i })).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test("the open command palette has no serious accessibility violations (WCAG AA)", async ({
    page,
  }) => {
    await page.goto("/books", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /search foxing/i }).click();
    await expect(page.getByRole("dialog", { name: /command menu/i })).toBeVisible();
    await expectNoSeriousViolations(page);
  });
});
