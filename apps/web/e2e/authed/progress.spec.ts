import { expect, test } from "@playwright/test";

// A book Foxing holds no text for: a club pick on the live site, and in scripts/seed.sql for a local run.
const slug = "tom-lake-patchett";

test.describe("progress said by hand (signed in)", () => {
  test("a reader says the page they are on in a book Foxing has no text for", async ({ page }) => {
    // The shelf and the place are answered here, so the test account shelves nothing and no reading is counted.
    const mine = {
      status: null as string | null,
      progressPct: 0,
      progress: null,
      shelfIds: [],
      startedAt: null,
      finishedAt: null,
      pageCountOverride: null as number | null,
      format: null as string | null,
      audioMinutes: null,
    };
    let sent: { format?: string; page?: number; pageCountOverride?: number } = {};
    await page.route(/\/api\/v1\/library\/[^/]+(\/progress)?$/, (route) => {
      const request = route.request();
      if (request.url().endsWith("/statuses")) return route.continue();
      if (request.method() === "GET") return route.fulfill({ json: mine });
      if (request.method() !== "PUT") return route.abort();
      if (!request.url().endsWith("/progress")) {
        mine.status = (request.postDataJSON() as { status: string }).status;
        return route.fulfill({ json: { userBook: {} } });
      }
      sent = request.postDataJSON() as typeof sent;
      mine.format = sent.format ?? null;
      mine.pageCountOverride = sent.pageCountOverride ?? null;
      mine.progressPct = ((sent.page ?? 0) / (sent.pageCountOverride ?? 1)) * 100;
      return route.fulfill({ json: mine });
    });

    await page.goto(`/books/${slug}`, { waitUntil: "networkidle" });
    await page.getByRole("group", { name: "Shelf" }).getByText("Reading").click();
    await page.getByRole("button", { name: "Update progress" }).click();
    await page.getByLabel("How you are reading it").selectOption({ label: "Paper" });
    // With the copy's page count, the place is a page and no longer a percent.
    await page.getByLabel("Pages in your copy").fill("400");
    await page.getByLabel("Page you are on").fill("100");
    await page.getByRole("button", { name: "Save" }).click();

    // The form closes on the place it saved.
    await expect(page.getByText("Page 100 of 400")).toBeVisible();
    await expect(page.getByRole("button", { name: "Update progress" })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(sent).toEqual({ format: "print", page: 100, pageCountOverride: 400 });

    // An audiobook is said in time, and a time that is not one is refused before anything is sent.
    await page.getByRole("button", { name: "Update progress" }).click();
    await page.getByLabel("How you are reading it").selectOption({ label: "Audiobook" });
    await page.getByLabel("Length of the audiobook").fill("ten hours");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("alert")).toContainText("hours and minutes");
    expect(sent.page).toBe(100);
  });
});
