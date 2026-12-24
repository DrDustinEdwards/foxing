import { expect, test } from "@playwright/test";
import { failApiWrite, removeAndWait } from "../helpers";

const slug = process.env.E2E_BOOK_SLUG ?? "said-the-fisherman-pickthall";

test.describe("library writes (signed in)", () => {
  let shelf = "";

  // Whatever failed, the shelf this run made does not stay on the shared account.
  test.afterEach(async ({ page, baseURL }) => {
    if (!shelf) return;
    const headers = { origin: baseURL ?? "" };
    const res = await page.request.get("/api/v1/shelves", { headers });
    expect(res.ok(), "the shelves were not listed to clean up").toBe(true);
    const { shelves } = (await res.json()) as { shelves: { id: string; name: string }[] };
    for (const s of shelves.filter((s) => s.name === shelf)) {
      const gone = await page.request.delete(`/api/v1/shelves/${s.id}`, { headers });
      expect(gone.ok(), `${s.name} was not removed`).toBe(true);
    }
    shelf = "";
  });

  test("choosing a status from the visible select issues the write and reflects it", async ({
    page,
  }) => {
    const writes: number[] = [];
    page.on("response", (r) => {
      if (/\/api\/v1\/library\//.test(r.url()) && r.request().method() === "PUT") {
        writes.push(r.status());
      }
    });

    await page.goto(`/books/${slug}`, { waitUntil: "networkidle" });

    // The control is the visible native <select>. A signed-out user would see a
    // "Sign in to track" link instead, so this also proves we are really signed in.
    const control = page.getByRole("combobox", { name: /reading status/i });
    await expect(control).toBeVisible();

    // Two selections guarantee a change event regardless of the starting status;
    // the flow must end on "Reading".
    await control.selectOption({ label: "Finished" });
    await control.selectOption({ label: "Reading" });
    await expect(control).toHaveValue("reading");

    expect(writes.length).toBeGreaterThan(0);
    for (const status of writes) expect(status).toBeLessThan(300);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("a failed status write is surfaced, not silently swallowed", async ({ page }) => {
    await failApiWrite(page, /\/api\/v1\/library\//, "PUT");

    await page.goto(`/books/${slug}`, { waitUntil: "networkidle" });
    const control = page.getByRole("combobox", { name: /reading status/i });
    await expect(control).toBeVisible();

    await control.selectOption({ label: "Paused" });
    await expect(page.getByRole("alert")).toContainText(/could not save/i);
  });

  test("creating then removing a shelf through the visible controls", async ({ page }) => {
    const name = `e2e-shelf-${Date.now()}`;
    shelf = name;
    await page.goto("/library", { waitUntil: "networkidle" });

    // ShelvesCard: type into the visible "New shelf" input and click Add.
    await page.getByPlaceholder("New shelf").fill(name);
    await page.getByRole("button", { name: /^add$/i }).click();

    const shelfLink = page.getByRole("link", { name });
    await expect(shelfLink).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);

    // Clean up so the shared e2e account stays tidy; this also exercises delete.
    const remove = page.locator("li", { hasText: name }).getByRole("button", { name: /^remove$/i });
    await removeAndWait(page, remove, /^\/api\/v1\/shelves\/[^/]+$/);
    await expect(shelfLink).toHaveCount(0);
  });
});
