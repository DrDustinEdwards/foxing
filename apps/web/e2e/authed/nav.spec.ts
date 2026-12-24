import { expect, test } from "@playwright/test";
import { expectHeaderClear } from "../helpers";

test.describe("header nav (signed in)", () => {
  test("every account-panel destination opens", async ({ page }) => {
    await page.goto("/today", { waitUntil: "networkidle" });
    const header = page.getByRole("banner");
    await header.getByRole("button", { name: /your account/i }).click();
    const panel = header.getByRole("group", { name: /your account/i });
    await expect(panel).toBeVisible();

    // Collect every real destination the panel exposes, then check each opens
    // itself, not a sign-in or error page. Sign out is a button, not a link, so it is excluded.
    const hrefs = await panel
      .getByRole("link")
      .evaluateAll((els) =>
        els
          .map((e) => (e as HTMLAnchorElement).getAttribute("href"))
          .filter((h): h is string => !!h && h.startsWith("/")),
      );
    expect(hrefs.length).toBeGreaterThan(5);

    for (const href of hrefs) {
      const res = await page.request.get(href);
      expect(res.status(), href).toBe(200);
      expect(new URL(res.url()).pathname).toBe(new URL(href, page.url()).pathname);
    }
  });

  test("the header's links and controls never cover each other on a laptop", async ({ page }) => {
    await expectHeaderClear(page, "/today");
  });
});
