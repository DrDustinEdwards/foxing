// Checks shared by the browser specs: the accessibility scan and the forced API failure.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

export async function expectNoSeriousViolations(page: Page, exclude?: string) {
  const axe = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]);
  if (exclude) axe.exclude(exclude);
  const results = await axe.analyze();
  const serious = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(serious, JSON.stringify(serious.map((v) => v.id))).toEqual([]);
}

/** No link or control of the header lies over another on `path`, at the widths laptops have. */
export async function expectHeaderClear(page: Page, path: string) {
  for (const width of [1200, 1280, 1366, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(path);
    expect(await headerOverlaps(page), `at ${width}px`).toEqual([]);
  }
}

/** The header's visible links and buttons that lie over one another, by name. */
function headerOverlaps(page: Page) {
  return page.getByRole("banner").evaluate((header) => {
    const boxes = [...header.querySelectorAll("a, button")]
      .filter((e) => e.checkVisibility() && !e.matches(".cap-skip-link, [href^='#']"))
      .map((e) => ({
        name: (e.getAttribute("aria-label") ?? e.textContent ?? "").trim(),
        box: e.getBoundingClientRect(),
      }))
      .filter(({ box }) => box.width > 1);
    return boxes.flatMap((a, i) =>
      boxes
        .slice(i + 1)
        .filter(
          ({ box }) =>
            a.box.left < box.right &&
            box.left < a.box.right &&
            a.box.top < box.bottom &&
            box.top < a.box.bottom,
        )
        .map((b) => `${a.name} over ${b.name}`),
    );
  });
}

/** Makes every `method` request matching `url` answer 500, so a spec can prove the failure is shown. */
export async function failApiWrite(page: Page, url: RegExp, method: string) {
  await page.route(url, (route) =>
    route.request().method() === method
      ? route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ status: 500, code: "server_error", detail: "boom" }),
        })
      : route.continue(),
  );
}

/**
 * Presses a Remove control, answers its question, and waits for the server to say it is gone. The page drops the row before the
 * request is answered, so a test that ends on the empty page can close it first and leave the row in the live database.
 */
export async function removeAndWait(page: Page, remove: Locator, path: RegExp) {
  await remove.click();
  const gone = page.waitForResponse(
    (r) => r.request().method() === "DELETE" && path.test(new URL(r.url()).pathname),
  );
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  expect((await gone).ok(), "the server did not remove it").toBe(true);
}

/** The signed-in account's handle, read from its own page. */
export async function handleFromMe(page: Page): Promise<string> {
  await page.goto("/me");
  const handle = await page
    .getByText(/^@[a-z0-9_.-]+$/i)
    .first()
    .innerText();
  return handle.replace(/^@/, "").trim();
}

/** Where the reader stands (reader-view sets it on each position change), so a page turn is waited on by its landing. */
export const readerPosition = (page: Page) =>
  page.getByTestId("reader-container").getAttribute("data-position");
