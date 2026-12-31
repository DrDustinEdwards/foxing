import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import JSZip from "jszip";
import { failApiWrite, removeAndWait, smallEpub } from "../helpers";

const slug = process.env.E2E_BOOK_SLUG ?? "said-the-fisherman-pickthall";

test.describe("library writes (signed in)", () => {
  let shelf = "";
  let uploaded = "";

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

  // Nor does a book it added.
  test.afterEach(async ({ page, baseURL }) => {
    if (!uploaded) return;
    const gone = await page.request.delete(`/api/v1/uploads/${uploaded}`, {
      headers: { origin: baseURL ?? "" },
    });
    expect(gone.ok(), "the uploaded book was not removed").toBe(true);
    uploaded = "";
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

  test("taking a book that was opened off the shelves asks first", async ({ page }) => {
    await page.goto(`/books/${slug}`, { waitUntil: "networkidle" });
    const shelf = page.getByRole("group", { name: "Shelf" });
    const finished = shelf.getByRole("radio", { name: "Finished" });
    await shelf.getByText("Finished").click();
    await expect(finished).toBeChecked();
    await expect(page.getByText("Saving...")).toHaveCount(0);

    const more = page.getByRole("combobox", { name: "Reading status" });
    const asked = page.getByRole("alertdialog", { name: /from your library/i });
    await more.selectOption({ label: "Remove from library" });
    await asked.getByRole("button", { name: "Keep it" }).click();
    await expect(asked).toBeHidden();
    await expect(finished).toBeChecked();

    await more.selectOption({ label: "Remove from library" });
    const gone = page.waitForResponse(
      (r) => r.request().method() === "DELETE" && /\/api\/v1\/library\//.test(r.url()),
    );
    await asked.getByRole("button", { name: "Remove" }).click();
    expect((await gone).ok(), "the server did not remove it").toBe(true);
    await expect(finished).not.toBeChecked();

    // The other specs find it on Reading.
    await shelf.getByText("Reading").click();
    await expect(shelf.getByRole("radio", { name: "Reading" })).toBeChecked();
    await expect(page.getByText("Saving...")).toHaveCount(0);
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

  test("a book the reader adds can be downloaded as an EPUB, then removed", async ({ page }) => {
    const title = `E2E Upload ${Date.now()}`;
    await page.goto("/library", { waitUntil: "networkidle" });
    const added = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/api/v1/uploads"),
    );
    const picker = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Add your own book" }).click();
    await (
      await picker
    ).setFiles({
      name: "mine.epub",
      mimeType: "application/epub+zip",
      buffer: await smallEpub(title),
    });
    uploaded = ((await (await added).json()) as { bookId: string }).bookId;

    const card = page.locator(".fx-library-card-2").filter({ hasText: title });
    const download = page.waitForEvent("download");
    // The book is unpacked after the upload is answered; the page asks again until it is ready.
    await card.getByRole("link", { name: "Download EPUB" }).click({ timeout: 20_000 });
    const file = await download;
    expect(file.suggestedFilename()).toBe(`${title}.epub`);
    const book = await JSZip.loadAsync(await readFile(await file.path()), { checkCRC32: true });
    expect(await book.file("c1.xhtml")!.async("string")).toContain("A page of my own.");

    await removeAndWait(
      page,
      card.getByRole("button", { name: "Remove upload" }),
      /\/api\/v1\/uploads\//,
    );
    uploaded = "";
    await expect(card).toHaveCount(0);
  });

  test("files dropped on the page are each sent, and one that is no book is refused before it is sent", async ({
    page,
  }) => {
    let sent = 0;
    await page.route("**/api/v1/uploads", (route) => {
      sent++;
      return route.abort();
    });
    await page.goto("/library", { waitUntil: "networkidle" });
    const drag = (type: string, names: string[]) =>
      page.evaluate(
        ([type, names]) => {
          const dataTransfer = new DataTransfer();
          for (const name of names) dataTransfer.items.add(new File(["x"], name));
          document.body.dispatchEvent(
            new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }),
          );
        },
        [type, names] as const,
      );
    await drag("dragover", ["scan.pdf"]);
    await expect(page.getByText("Drop your books to add them")).toBeVisible();
    await drag("drop", ["scan.pdf"]);
    await expect(page.getByText("Drop your books to add them")).toHaveCount(0);
    await expect(page.getByRole("alert")).toContainText("Choose an EPUB or Kindle file");
    expect(sent).toBe(0);
    // Several at once: each book is sent in turn, and the one that is no book is named.
    await drag("drop", ["one.epub", "scan.pdf", "two.epub"]);
    await expect.poll(() => sent).toBe(2);
    await expect(page.getByText("scan.pdf: Choose an EPUB or Kindle file")).toBeVisible();
  });

  test("a book read somewhere else is shelved from a search that finds nothing", async ({
    page,
  }) => {
    // Answered here: a kept title is a book row that only an admin could take back out of the live catalog.
    let sent: unknown;
    await page.route("**/api/v1/library/import", (route) => {
      sent = route.request().postDataJSON();
      return route.fulfill({
        json: { done: 1, matched: 0, found: 0, kept: 1, already: 0, skipped: 0, full: 0, club: 0 },
      });
    });
    await page.goto("/search?q=qzxvjkwpq", { waitUntil: "networkidle" });
    await page.getByText("Still can't find it?").click();
    await expect(page.getByLabel("Book title")).toHaveValue("qzxvjkwpq");
    await page.getByLabel("Author", { exact: true }).fill("Nobody Atall");
    await page.getByRole("button", { name: "Add to my shelf" }).click();
    await expect(page).toHaveURL(/\/library$/);
    expect(sent).toEqual({
      rows: [{ title: "qzxvjkwpq", author: "Nobody Atall", status: "reading" }],
    });
  });

  test("a book Foxing does not carry is shelved from the search in one tap", async ({ page }) => {
    // Both answered here: a shelved work is a community book that only an admin could take back out of the live catalog.
    let sent: unknown;
    await page.route("**/api/v1/search/elsewhere*", (route) =>
      route.fulfill({
        json: {
          books: [{ key: "OL1W", title: "A Book From Afar", author: "Some Writer", year: 2023 }],
        },
      }),
    );
    await page.route("**/api/v1/library/elsewhere", (route) => {
      sent = route.request().postDataJSON();
      return route.fulfill({ status: 201, json: { slug } });
    });
    await page.goto("/search?q=afar", { waitUntil: "networkidle" });
    await page
      .getByRole("combobox", { name: "Add A Book From Afar to my shelf" })
      .selectOption({ label: "Finished" });
    // The list stays, so more can be added; the added book now links to its page.
    const more = page.getByRole("region", { name: "More books" });
    await expect(more.getByRole("link", { name: "On your shelf" })).toHaveAttribute(
      "href",
      `/books/${slug}`,
    );
    // The reader's place is kept: the focus moves from the select to the link that replaced it.
    await expect(more.getByRole("link", { name: "On your shelf" })).toBeFocused();
    expect(sent).toEqual({ key: "OL1W", status: "finished" });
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
