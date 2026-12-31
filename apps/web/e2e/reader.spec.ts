import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousViolations, readerPosition } from "./helpers";

// The reader signed out: open, turn a page, jump by the contents, and the chrome's accessibility.
const SLUG = process.env.E2E_BOOK_SLUG ?? "said-the-fisherman-pickthall";

// Readium renders each resource into a blob-URL iframe (a prev/current/next pool).
// Wait until at least one holds real prose (a comfortable amount of text).
async function waitForRenderedText(page: Page, minChars = 120): Promise<void> {
  await expect
    .poll(
      async () => {
        let max = 0;
        for (const f of page.frames()) {
          if (!f.url().startsWith("blob:")) continue;
          const len = await f
            .evaluate(() => document.body?.innerText?.trim().length ?? 0)
            .catch(() => 0);
          max = Math.max(max, len);
        }
        return max;
      },
      { timeout: 30000, intervals: [500, 1000] },
    )
    .toBeGreaterThan(minChars);
}

/** What `read` finds on each of the book's pages on screen; a page replaced while it was asked is left out. */
async function inBook<T>(page: Page, read: () => T): Promise<T[]> {
  const frames = page.frames().filter((f) => f.url().startsWith("blob:"));
  const found = await Promise.all(
    frames.map((f) =>
      f
        .evaluate(read)
        .then((value) => [value as T])
        .catch(() => []),
    ),
  );
  return found.flat();
}

test.describe("reader", { tag: "@live" }, () => {
  test("opens, renders, paginates, and jumps via the TOC", async ({ page }) => {
    await page.goto(`/read/${SLUG}`);

    // Engine mounts client-side; loading overlay clears and book text renders. The empty "Saving..." status line stays.
    await waitForRenderedText(page);
    await expect(page.getByRole("status").filter({ hasText: "Opening book" })).toHaveCount(0);
    await expect(page.getByLabel("Reading progress")).toBeVisible();

    // The book's pages are set in Source Serif 4, and the page's policy lets the file in.
    const faces = () =>
      inBook(
        page,
        () =>
          getComputedStyle(document.body).fontFamily.includes("Source Serif 4") &&
          document.fonts.check('1em "Source Serif 4"'),
      );
    await expect.poll(async () => (await faces()).includes(true)).toBe(true);

    const start = await readerPosition(page);
    await page.getByRole("button", { name: "Next page" }).click();
    await expect.poll(() => readerPosition(page)).not.toBe(start);

    // A chapter picked in the contents closes them and lands at the start of another of the book's files ("<file>@0").
    const turned = await readerPosition(page);
    await page.getByRole("button", { name: "Contents" }).click();
    const toc = page.getByRole("navigation", { name: /table of contents/i });
    await expect(toc).toBeVisible();
    await toc.getByRole("button").nth(8).click();
    await expect(toc).toHaveCount(0);
    await expect.poll(() => readerPosition(page)).not.toBe(turned);
    await waitForRenderedText(page);
  });

  test("without an account, opens again at the page left", async ({ page }) => {
    await page.goto(`/read/${SLUG}`);
    await waitForRenderedText(page);
    await page.getByRole("button", { name: "Contents" }).click();
    const toc = page.getByRole("navigation", { name: /table of contents/i });
    await toc.getByRole("button").nth(8).click();
    await expect.poll(() => readerPosition(page)).toMatch(/@0$/);
    const top = await readerPosition(page);
    await page.getByRole("button", { name: "Next page" }).click();
    await expect.poll(() => readerPosition(page)).not.toBe(top);
    const left = await readerPosition(page);
    await page.goto("/");
    await page.goto(`/read/${SLUG}`);
    await waitForRenderedText(page);
    await expect.poll(() => readerPosition(page)).toBe(left);
  });

  test("opens dark on a dark device, and in the theme a reader saved", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(`/read/${SLUG}`);
    await waitForRenderedText(page);
    const canvas = () =>
      page.evaluate(
        () =>
          getComputedStyle(document.body.querySelector("header")!.parentElement!).backgroundColor,
      );
    const pages = () =>
      inBook(page, () => getComputedStyle(document.documentElement).backgroundColor);
    expect(await canvas()).toBe("rgb(19, 19, 20)");
    expect(await pages()).toContain("rgb(19, 19, 20)");

    await page.getByRole("button", { name: "Aa, text settings" }).click();
    await page.getByRole("button", { name: "Sepia" }).click();
    await page.reload();
    await waitForRenderedText(page);
    expect(await canvas()).toBe("rgb(245, 237, 218)");
    expect(await pages()).toContain("rgb(245, 237, 218)");
  });

  test("a drawing on a light page stays dark ink under a dark device", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() =>
      localStorage.setItem("foxing.reader.settings", '{"theme":"light"}'),
    );
    await page.goto(`/read/${SLUG}`);
    await waitForRenderedText(page);
    // The title page's drawing, which the book's own style sheet would turn white for the device.
    const drawings = async () =>
      (
        await inBook(page, () =>
          [...document.querySelectorAll('img[class*="black-on-transparent"]')].map(
            (i) => getComputedStyle(i).filter,
          ),
        )
      ).flat();
    await expect.poll(async () => [...new Set(await drawings())]).toEqual(["none"]);
  });

  test("reader chrome has no serious/critical accessibility violations", async ({ page }) => {
    await page.goto(`/read/${SLUG}`);
    await waitForRenderedText(page);
    // Scan our chrome only; the book content iframe is publisher HTML we do not own.
    await expectNoSeriousViolations(page, '[data-testid="reader-container"]');
  });

  test("the top bar takes no tap until its scripts have run", async ({ page }) => {
    let release = () => {};
    const scripts = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\.js(\?|$)/, async (route) => {
      await scripts;
      await route.continue();
    });
    await page.goto(`/read/${SLUG}`, { waitUntil: "commit" });
    const ask = page.getByRole("button", { name: "Ask about this book" });
    await expect(ask).toBeDisabled();
    release();
    await ask.click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
});
