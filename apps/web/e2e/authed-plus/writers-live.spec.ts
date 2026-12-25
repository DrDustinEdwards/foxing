import { expect, test } from "@playwright/test";
import { WRITERS_OPEN } from "../../../../packages/client/src/not-open";

// A writer's side through the visible pages only: the page saved, a book started, a chapter written, put on the page and read by
// someone signed out, then taken off. A book readers could open is only ever withdrawn, so one is kept and used again, not removed.
// No membership or price, which need payouts; the account's page is left closed.
// No step waits for ever, so one that cannot happen is named rather than the whole test running out.
test.use({ actionTimeout: 30_000, navigationTimeout: 30_000 });
// Until writers' pages open (NOT_OPEN), these pages answer 404, which e2e/shell.spec.ts checks; this runs from the day they open.
test.skip(!WRITERS_OPEN, "Writers' pages are not open yet");

test("a writer puts a book on their page, a visitor reads it, and takes it off", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const title = "Browser test book";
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

    await page.goto("/write", { waitUntil: "networkidle" });
    const kept = page.getByRole("link", { name: title, exact: true });
    if (await kept.count()) {
      await kept.first().click();
    } else {
      await page.goto("/write/new", { waitUntil: "networkidle" });
      await page.getByLabel("Title").fill(title);
      await page.getByLabel("Name on the cover").fill("A test writer");
      await page.getByRole("radio").first().check();
      await page.getByLabel(/In your words/).fill("Written by a browser test.");
      await page.getByRole("button", { name: "Save", exact: true }).click();
    }
    await page.waitForURL(/\/write\/(?!new)[^/]+$/);
    release = new URL(page.url()).pathname.split("/").pop();
    // A run that stopped early can leave the book on the page, where the form offers Save instead of putting it there.
    const before = await page.request.delete(`/api/v1/releases/${release}/page`, {
      headers: { Origin: baseURL! },
    });
    expect(before.ok(), `clearing an earlier run answered ${before.status()}`).toBe(true);
    await page.reload({ waitUntil: "networkidle" });

    const add = page.getByRole("button", { name: "Add a chapter" });
    await expect(add.or(page.getByRole("textbox", { name: "Text", exact: true }))).toBeVisible();
    if (!(await page.getByText("The first evening").count())) {
      // A book with no chapter yet shows the form already open.
      if (await add.isVisible()) await add.click();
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
    }

    // The box ticks once the answer is saved.
    const select = page.getByLabel("This book is not in Amazon's KDP Select");
    if (!(await select.isChecked())) await select.click();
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
    await out.goto(`/writers/${username}`);
    await expect(out.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await out.getByRole("link", { name: /the first evening/i }).click();
    await expect(out).toHaveURL(/\/read\//);
    await expect(out.frameLocator("iframe").first().getByText("A lamp was lit")).toBeVisible({
      timeout: 30_000,
    });
    await visitor.close();
  } finally {
    if (release) {
      const off = await page.request.delete(`/api/v1/releases/${release}/page`, {
        headers: { Origin: baseURL! },
      });
      expect(off.ok(), `taking the book off answered ${off.status()}`).toBe(true);
    }
    await savePage(false);
  }
});
