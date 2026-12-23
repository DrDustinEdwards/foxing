import { expect, test } from "@playwright/test";

// The free dictionary as a signed-in reader meets it: double-click a word in the book, press Define, read the entry.
// It is the live proof that dictionary_words is loaded, so it fails on an empty table.
const SLUG = "sailing-alone-around-the-world-slocum";
// Plain English that any stretch of prose has and that the dictionary must hold.
const WORDS = "the|and|was|that|with|from";

test("a word in the book opens its definition", { tag: "@live" }, async ({ page }) => {
  await page.goto(`/read/${SLUG}`);
  // The signed-in reader may resume anywhere in the book, so look for the word on whatever page is showing.
  let spot: { x: number; y: number } | null = null;
  await expect
    .poll(
      async () => {
        for (const frame of page.frames()) {
          if (!frame.url().startsWith("blob:")) continue;
          // Readium keeps the previous and next pages in hidden frames: only a visible one can be clicked.
          const element = await frame.frameElement().catch(() => null);
          if (!element || !(await element.isVisible())) continue;
          const box = await element.boundingBox();
          if (!box) continue;
          const at = await frame.evaluate((words) => {
            const word = new RegExp(`\\b(${words})\\b`);
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              const match = word.exec(node.textContent ?? "");
              if (!match) continue;
              const range = document.createRange();
              range.setStart(node, match.index);
              range.setEnd(node, match.index + match[0].length);
              const r = range.getBoundingClientRect();
              const x = r.x + r.width / 2;
              const y = r.y + r.height / 2;
              if (r.width && x > 0 && x < innerWidth && y > 0 && y < innerHeight) return { x, y };
            }
            return null;
          }, WORDS);
          if (at) spot = { x: box.x + at.x, y: box.y + at.y };
          if (spot) return true;
        }
        await page.getByRole("button", { name: "Next page" }).click();
        return false;
      },
      { timeout: 20_000, intervals: [1000] },
    )
    .toBe(true);

  const { x, y } = spot!;
  await page.mouse.dblclick(x, y);
  await page.getByRole("button", { name: "Define", exact: true }).click();

  const panel = page.getByRole("dialog", { name: "Dictionary" });
  await expect(panel.getByRole("listitem").first()).toBeVisible();
  await expect(panel.getByRole("link", { name: "Wiktionary" })).toBeVisible();
});
