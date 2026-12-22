import { expect, test } from "@playwright/test";

// The free dictionary on the live table: a reader double-clicks a word on the page, presses Define, and the side
// panel shows an entry credited to Wiktionary. Nothing is saved, so there is nothing to clean up.
const SLUG = "sailing-alone-around-the-world-slocum";

test("a reader looks up a word in the book", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto(`/read/${SLUG}`);

  const toolbar = page.getByRole("toolbar", { name: /highlight selection/i });
  const define = toolbar.getByRole("button", { name: "Define" });
  // The reader keeps the pages beside this one in hidden frames: the word comes from a frame a click can reach.
  await expect(async () => {
    for (const handle of await page.locator("iframe").elementHandles()) {
      const frame = await handle.contentFrame();
      if (!frame?.url().startsWith("blob:")) continue;
      const paragraph = frame.locator("p").filter({ hasText: /\b[a-z]{5,}\b/ }).first();
      if (!(await paragraph.isVisible().catch(() => false))) continue;
      await paragraph.dblclick({ position: { x: 60, y: 8 }, timeout: 2_000 }).catch(() => {});
      if (await define.isVisible()) return;
    }
    throw new Error("no word on the page opened the selection toolbar with Define");
  }).toPass({ timeout: 45_000 });
  await define.click();

  const panel = page.getByRole("dialog", { name: "Dictionary" });
  await expect(panel.getByRole("link", { name: /wiktionary/i })).toBeVisible();
  await expect(panel.getByRole("alert")).toHaveCount(0);
});
