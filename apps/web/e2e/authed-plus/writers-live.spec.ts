import { expect, test } from "@playwright/test";

// A writer's side through the visible pages only: the page saved, a book started, a chapter written, put on the page and read by
// someone signed out, then taken off and removed. No membership or price, which need payouts; the account's page is left closed.
test("a writer puts a book on their page, a visitor reads it, and it is removed", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const title = `Browser test book ${Date.now().toString(36)}`;
  const me = await page.request.get("/api/v1/me");
  const username: string = (await me.json()).profile.username;
  const savePage = async (open: boolean) => {
    await page.goto("/write/page", { waitUntil: "networkidle" });
    await page.getByLabel("About you and your books").fill("Made by a browser test.");
    await page.getByLabel("Open to readers").setChecked(open);
    await page.getByRole("button", { name: /^(Make my page|Save)$/ }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  };
  let release: string | undefined;
  try {
    await savePage(true);

    await page.goto("/write/new", { waitUntil: "networkidle" });
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Name on the cover").fill("A test writer");
    await page.getByRole("radio").first().check();
    await page.getByLabel(/In your words/).fill("Written by a browser test.");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.waitForURL(/\/write\/(?!new)[^/]+$/);
    release = new URL(page.url()).pathname.split("/").pop();

    await page.getByRole("button", { name: "Add a chapter" }).click();
    const chapter = page
      .locator("form")
      .filter({ has: page.getByRole("textbox", { name: "Text", exact: true }) });
    await chapter.getByLabel("Title").fill("The first evening");
    await chapter
      .getByRole("textbox", { name: "Text", exact: true })
      .fill("A lamp was lit, and nobody spoke.");
    await chapter.getByLabel("Ready for readers").check();
    await chapter.locator('button[type="submit"]').click();
    await expect(chapter).toHaveCount(0);

    // The box ticks once the answer is saved.
    const select = page.getByLabel("This book is not in Amazon's KDP Select");
    await select.click();
    await expect(select).toBeChecked();
    await page.getByLabel("Free first chapters").fill("1");
    // A chapter with no date stays closed.
    await page.getByRole("button", { name: "Fill the empty dates" }).click();
    await page.getByRole("button", { name: "Put it on my page" }).click();
    await expect(page.getByRole("button", { name: "Take it off" })).toBeVisible();

    const visitor = await browser.newContext({
      baseURL,
      storageState: { cookies: [], origins: [] },
    });
    const out = await visitor.newPage();
    await out.goto(`/writers/${username}`, { waitUntil: "networkidle" });
    await expect(out.getByRole("heading", { name: title })).toBeVisible();
    await out.getByRole("link", { name: /the first evening/i }).click();
    await expect(out).toHaveURL(/\/read\//);
    await expect(out.frameLocator("iframe").first().getByText("A lamp was lit")).toBeVisible({
      timeout: 30_000,
    });
    await visitor.close();
  } finally {
    if (release) {
      const gone = await page.request.delete(`/api/v1/releases/${release}`, {
        headers: { Origin: baseURL! },
      });
      expect(gone.ok(), `removing the book answered ${gone.status()}`).toBe(true);
    }
    await savePage(false);
  }
});
