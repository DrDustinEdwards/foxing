import { expect, test } from "@playwright/test";
import { NOT_OPEN } from "../../../packages/client/src/not-open";
import { expectNoSeriousViolations, expectHeaderClear } from "./helpers";

/** The run after a deploy, against the site itself and its catalog. */
const LIVE = !(process.env.PLAYWRIGHT_BASE_URL ?? "localhost").includes("localhost");

// The anonymous app shell on Capsomer's site header. The signed-in side is
// e2e/authed/shell.spec.ts. The header's own behavior (panels, the phone sheet,
// Escape) is Capsomer's and tested there; these lock what Foxing puts in it.
test.describe("app shell", () => {
  test('"/" stays the marketing page for anonymous visitors, and its example club works', async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("heading", { level: 1, name: /just finish the foxing book/i }),
    ).toBeVisible();

    // Its example club opens a note as the slider reaches the note's chapter.
    const slider = page.getByRole("slider", { name: "Drag to read ahead." });
    const last = page.getByText("I gasped on the train.");
    await expect(page.getByText("3 more notes are waiting in later chapters.")).toBeVisible();
    await expect(last).toBeHidden();
    await slider.focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
    await expect(slider).toHaveAttribute("aria-valuetext", "12 of 24 chapters read");
    await expect(last).toBeVisible();
    await expect(page.getByText("Every note is open.")).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test("the connector page copies the line that tells an AI app to check Foxing first", async ({
    page,
    context,
    browserName,
  }) => {
    if (browserName === "chromium") await context.grantPermissions(["clipboard-write"]);
    await page.goto("/connector", { waitUntil: "networkidle" });
    const step = page.locator("#tell");
    await step.getByRole("button", { name: "Copy the line" }).click();
    await expect(step.getByRole("status")).toHaveText("Copied.");
    await expectNoSeriousViolations(page);
  });

  test("its example club works for a reader who came by a link, with no page load", async ({
    page,
  }) => {
    await page.goto("/search", { waitUntil: "networkidle" });
    const loaded = await page.evaluate(() => performance.timeOrigin);
    await page.getByRole("banner").getByRole("link", { name: "Foxing", exact: true }).click();
    const slider = page.getByRole("slider", { name: "Drag to read ahead." });
    await slider.focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
    await expect(page.getByText("I gasped on the train.")).toBeVisible();
    await expect(page.getByText("Every note is open.")).toBeVisible();
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(loaded);
  });

  test("a chart's toolbar shows its inline icons and responds to hover", async ({ page }) => {
    await page.goto("/demos/stats", { waitUntil: "networkidle" });
    const toolbar = page.getByRole("toolbar", { name: "Chart controls" }).first();
    await expect(toolbar).toBeVisible();
    // Enarratio 0.12.2: icons are inline SVG, not CSS masks that a page's img-src blocks.
    const icon = toolbar.locator("svg.enarratio-icon").first();
    await expect(icon).toBeVisible();
    const button = toolbar.getByRole("button").first();
    const background = () => button.evaluate((el) => getComputedStyle(el).backgroundColor);
    const rest = await background();
    await button.hover();
    await expect.poll(background).not.toBe(rest);
  });

  test("anonymous header shows Sign in and Join free, not the account button", async ({ page }) => {
    await page.goto("/books");
    // Scope to the header, the one place that offers them.
    const header = page.getByRole("banner");
    await expect(header.getByRole("link", { name: /^sign in$/i })).toBeVisible();
    await expect(header.getByRole("link", { name: /^join free$/i })).toBeVisible();
    await expect(header.getByRole("button", { name: /your account/i })).toHaveCount(0);
  });

  test("the Books panel opens, and every header link resolves", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const header = page.getByRole("banner");

    const hrefs = new Set<string>();
    async function collect(scope: ReturnType<typeof page.locator>) {
      for (const href of await scope
        .locator("a[href]")
        .evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""))) {
        // Internal paths only; skip anchors, mailto, and external URLs.
        // The panel's one book is the live catalog's, which a test database may not hold: its page is opened on the live run.
        if (href.startsWith("/") && !href.startsWith("//") && (LIVE || !href.startsWith("/books/")))
          hrefs.add(href);
      }
    }

    await collect(header);
    await header.getByRole("button", { name: /^books$/i }).click();
    const books = header.getByRole("group", { name: /^books$/i });
    await expect(books.getByRole("link", { name: /all books/i })).toBeVisible();
    await expect(books.getByRole("link", { name: /^romance$/i })).toBeVisible();
    await collect(books);
    await expect(books.getByRole("link", { name: /book club picks/i })).toBeVisible();

    expect(hrefs.size).toBeGreaterThan(0);
    for (const href of hrefs) {
      const res = await page.request.get(href);
      expect(res.status(), href).toBe(200);
    }
  });

  // What is not open yet (NOT_OPEN) has no page, and neither the header, the footer, nor the sitemap names one.
  test("a page that is not open answers 404 and is offered nowhere", async ({ page }) => {
    const closed = NOT_OPEN.flatMap((f) => f.pages)
      .filter((path) => !path.includes(":"))
      .map((path) => `/${path}`);
    for (const path of closed) expect((await page.request.get(path)).status(), path).toBe(404);

    await page.goto("/books", { waitUntil: "networkidle" });
    const hrefs = await page
      .locator("a[href]")
      .evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""));
    expect(hrefs.length).toBeGreaterThan(20);
    expect(hrefs.filter((href) => closed.includes(href))).toEqual([]);

    const sitemap = await (await page.request.get("/sitemap.xml")).text();
    expect(closed.filter((path) => sitemap.includes(`${path}</loc>`))).toEqual([]);
  });

  test("the open Books panel has no serious accessibility violations (WCAG AA)", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const header = page.getByRole("banner");
    await header.getByRole("button", { name: /^books$/i }).click();
    await expect(header.getByRole("group", { name: /^books$/i })).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test("the header's links and controls never cover each other on a laptop", async ({ page }) => {
    await expectHeaderClear(page, "/books");
  });
});
