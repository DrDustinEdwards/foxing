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

    // A signed-out user would see a "Sign in to track" link instead of these, so this also
    // proves we are really signed in.
    // Two selections guarantee a change event regardless of the starting status;
    // the flow must end on "Reading".
    const shelf = page.getByRole("group", { name: "Shelf" });
    await shelf.getByText("Finished").click();
    await shelf.getByText("Reading").click();
    await expect(shelf.getByRole("radio", { name: "Reading" })).toBeChecked();

    await expect.poll(() => writes.length).toBeGreaterThan(0);
    for (const status of writes) expect(status).toBeLessThan(300);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("the arrow keys choose a shelf without losing their place, and the last choice is the one saved", async ({
    page,
  }) => {
    await page.goto(`/books/${slug}`, { waitUntil: "networkidle" });
    const shelf = page.getByRole("group", { name: "Shelf" });
    await shelf.getByText("Finished").click();
    await shelf.getByText("Want to").click();
    await expect(page.getByText("Saving...")).toHaveCount(0);

    const sent: unknown[] = [];
    await page.route(/\/api\/v1\/library\//, async (route) => {
      if (route.request().method() !== "PUT") return route.continue();
      sent.push(route.request().postDataJSON());
      // Slow enough that the second choice is made while the first is being saved.
      await new Promise((done) => setTimeout(done, 500));
      await route.continue();
    });
    await shelf.getByRole("radio", { name: "Want to" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByText("Saving...")).toBeVisible();
    await page.keyboard.press("ArrowRight");
    const finished = shelf.getByRole("radio", { name: "Finished" });
    await expect(finished).toBeFocused();
    await expect(page.getByText("Saving...")).toHaveCount(0);
    await expect(finished).toBeChecked();
    expect(sent.at(-1)).toEqual({ status: "finished" });

    // The list's own name is no shelf, so it cannot be chosen.
    const more = page.getByRole("combobox", { name: /reading status/i });
    await more.selectOption({ label: "Paused" });
    await expect(more.getByRole("option", { name: "More shelves" })).toBeDisabled();
  });

  test("a ready upload offers its file, named for the book, and one still being added does not", async ({
    page,
  }) => {
    const upload = (bookId: string, title: string, fileStatus: string) => ({
      bookId,
      title,
      fileStatus,
      fileProblem: null,
      slug: bookId,
      author: "A. Writer",
      status: "paused",
      progressPct: 0,
      coverUrl: null,
      updatedAt: 0,
      finishedAt: null,
      readable: fileStatus === "ready",
    });
    await page.route(/\/api\/v1\/library\?.*status=paused/, (route) =>
      route.fulfill({
        json: {
          books: [upload("mine", "My Own Book", "ready"), upload("new", "Just Added", "preparing")],
          counts: { paused: 2 },
          nextCursor: null,
        },
      }),
    );
    await page.route("**/api/v1/books/mine/file", (route) =>
      route.fulfill({ contentType: "application/epub+zip", body: "epub bytes" }),
    );
    await page.goto("/library", { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: /paused/i }).click();
    await expect(page.getByText("Just Added").first()).toBeVisible();
    const link = page.getByRole("link", { name: "Download EPUB" });
    await expect(link).toHaveCount(1);
    const file = page.waitForEvent("download");
    await link.click();
    expect((await file).suggestedFilename()).toBe("My Own Book.epub");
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
